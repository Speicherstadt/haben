import { formatEuro, legacySettlement } from "@haben/core";
import { lexToCents, mapPayments, type LexofficeSource, type LexVoucherListItem } from "@haben/import";
import { and, eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import { ohneJit } from "../../db/ohne-jit.ts";
import type { LegacyPayment, LexofficeImportProgress } from "../../db/schema.ts";
import { effectivePayment, effectiveStatus, gueltigeFassung, paymentStateAt } from "../auswertungen/index.ts";
import { importVoucher, listedVoucher } from "./lexoffice-belege.ts";
import { LexofficeError } from "./umzug-gemeinsam.ts";

/*
 * Ein weiterer Lauf zieht nach, was sich in Lexware Office seit der Übernahme geändert hat (#4516), über die Public API und die
 * Sicherung gleich. Die Archivkopie bleibt unverändert: Der Zahlungsstand kommt wie bei sevDesk als Nachtrag in
 * legacy_payment_states (#2645). Ein ungeprüfter Beleg hat noch keine Beträge; sobald er gebucht ist, löst eine neue Fassung ihn
 * ab (replaces_id). An Rechnungen und Belegen in Haben ändert beides nichts.
 */

export interface BekannterBeleg {
  id: string;
  status: string;
  gross: number;
  payment: LegacyPayment | null;
  /** Von wann der Stand in Haben ist */
  standVom: Date;
}

/** Die Belege aus Lexware Office mit dem Stand, mit dem Haben gerade rechnet */
export async function bekannteBelege(): Promise<Map<string, BekannterBeleg>> {
  const v = schema.lexofficeVouchers;
  // Ausdrücke über alle Belege: mit JIT dauerte schon das Kompilieren Sekunden (ohne-jit.ts)
  const rows = await ohneJit((tx) =>
    tx
      .select({
        lexofficeId: v.lexofficeId,
        id: v.id,
        status: effectiveStatus("lexoffice_vouchers"),
        gross: v.gross,
        payment: effectivePayment("lexoffice_vouchers"),
        stateAt: paymentStateAt("lexoffice_vouchers"),
        createdAt: v.createdAt,
        backupAt: sql<string | null>`${v.raw}->>'standVom'`,
      })
      .from(v)
      .where(and(eq(v.source, "lexoffice"), gueltigeFassung("lexoffice_vouchers"))),
  );
  return new Map(
    rows.map(({ lexofficeId, stateAt, createdAt, backupAt, ...row }) => {
      // Eine Sicherung ist nie jünger als ihr Import
      const archiviert = backupAt && Date.parse(backupAt) < createdAt.getTime() ? new Date(backupAt) : createdAt;
      return [lexofficeId, { ...row, standVom: stateAt ?? archiviert }];
    }),
  );
}

/** „overdue“ ist nur in der Belegliste ein Status: offen und über das Zahlungsziel (developers.lexware.io, Voucherlist Endpoint) */
const ohneFaelligkeit = (status: string) => (status === "overdue" ? "open" : status);

/** Nennt die Belegliste der API etwas anderes, als Haben kennt? Nur dann lohnt die Einzelabfrage (zwei Anfragen je Sekunde). */
function vielleichtGeaendert(item: LexVoucherListItem, bekannt: BekannterBeleg): boolean {
  if (ohneFaelligkeit(item.voucherStatus ?? "") !== ohneFaelligkeit(bekannt.status)) return true;
  if (item.openAmount != null && bekannt.payment && Math.abs(lexToCents(item.openAmount)) !== Math.abs(bekannt.payment.openAmount)) return true;
  return Date.parse(item.updatedDate ?? "") > bekannt.standVom.getTime();
}

const gleicherStand = (a: LegacyPayment, b: LegacyPayment | null) =>
  b !== null &&
  a.status === b.status &&
  a.openAmount === b.openAmount &&
  a.paidDate === b.paidDate &&
  a.items.length === b.items.length &&
  a.items.every((item, i) => item.type === b.items[i]!.type && item.date === b.items[i]!.date && item.amount === b.items[i]!.amount);

/** Ein teilweise offener Rest muss sich aus dem archivierten Betrag und den Zahlungen ergeben, sonst hat sich der Betrag geändert */
function pruefeBetrag(gross: number, payment: LegacyPayment): void {
  const bezahlt = Math.abs(gross) - Math.abs(payment.openAmount);
  const { mixed, settled } = legacySettlement(payment.items);
  if (payment.openAmount === 0 || mixed || settled === bezahlt) return;
  throw new LexofficeError(
    `Offener Betrag ${formatEuro(Math.abs(payment.openAmount))} und Zahlungen in Lexware Office passen nicht zum übernommenen Betrag ${formatEuro(Math.abs(gross))}; vermutlich wurde der Beleg dort geändert. In Haben bleibt er unverändert, bitte prüfen.`,
  );
}

/** Zieht einen schon übernommenen Beleg nach; true, wenn sich etwas geändert hat */
export async function zieheNach(
  lauf: { actor: string; importId: string; client: LexofficeSource; categories: Map<string, string>; progress: LexofficeImportProgress; listeVom: Date },
  item: LexVoucherListItem & { voucherType: string },
  bekannt: BekannterBeleg,
): Promise<boolean> {
  const { actor, importId, client } = lauf;
  const sicherungVom = client.standVom?.(item.id);
  const asOf = sicherungVom ? new Date(Math.min(Date.parse(sicherungVom), lauf.listeVom.getTime())) : lauf.listeVom;
  // Ohne Status ist es ein Beleg, den das Skript nicht laden konnte; eine ältere Sicherung sagt nichts über den Stand danach
  if (!item.voucherStatus || asOf <= bekannt.standVom) return false;
  if (bekannt.status === "unchecked") {
    if (item.voucherStatus === "unchecked") return false;
    return importVoucher(actor, importId, client, listedVoucher(item), lauf.categories, lauf.progress, bekannt.id);
  }
  if (!sicherungVom && !vielleichtGeaendert(item, bekannt)) return false;

  const antwort = await client.payments(item.id);
  const status = ohneFaelligkeit(antwort?.voucherStatus ?? item.voucherStatus);
  // Ohne Zahlungsdaten bleibt der Status; offen ist dann alles oder nichts, wie legacyOpenAt es rechnet
  const offen = ["open", "sepadebit"].includes(status) ? bekannt.gross : 0;
  const payment: LegacyPayment = antwort ? mapPayments(antwort) : { status: "", openAmount: offen, paidDate: null, items: [] };
  const gleich = antwort ? gleicherStand(payment, bekannt.payment) : true;
  if (gleich && status === ohneFaelligkeit(bekannt.status)) return false;
  pruefeBetrag(bekannt.gross, payment);
  await withActor(actor, (tx) =>
    tx
      .insert(schema.legacyPaymentStates)
      .values({ voucherId: bekannt.id, importId, asOf, status, payment, paymentIds: [], raw: { liste: item, zahlungen: antwort } })
      .onConflictDoNothing(),
  );
  return true;
}
