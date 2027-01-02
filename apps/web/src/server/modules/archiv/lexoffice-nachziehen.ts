import { formatEuro, legacySettlement } from "@haben/core";
import { lexToCents, mapPayments, type LexofficeSource, type LexVoucherListItem } from "@haben/import";
import { and, eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import { ohneJit } from "../../db/ohne-jit.ts";
import type { LegacyPayment, LexofficeImportProgress } from "../../db/schema.ts";
import { effectivePayment, effectiveStatus, gueltigeFassung, paymentStateAt } from "../auswertungen/index.ts";
import { importVoucher, listedVoucher, sperreUngebuchte } from "./lexoffice-belege.ts";
import { storableText } from "./umzug-gemeinsam.ts";

/*
 * Ein weiterer Lauf zieht nach, was sich in Lexware Office seit der Übernahme geändert hat (#4516), über die Public API und die
 * Sicherung gleich. Die Archivkopie bleibt unverändert: Der Zahlungsstand kommt wie bei sevDesk als Nachtrag in
 * legacy_payment_states (#2645). Ein ungeprüfter Beleg hat noch keine Beträge; sobald er gebucht ist, löst eine neue Fassung ihn
 * ab (replaces_id). Beides nur, solange aus dem Beleg in Haben noch nichts gebucht ist; sonst nennt der Lauf den Unterschied nur.
 */

export interface BekannterBeleg {
  id: string;
  status: string;
  gross: number;
  /** Brutto der Quelle vor Abzug der Abschläge; bei einer Schlussrechnung mehr als `gross` */
  vollerBetrag: number | null;
  payment: LegacyPayment | null;
  /** Von wann der Stand in Haben ist */
  standVom: Date;
  /** Als Rechnung oder Beleg in Haben gebucht */
  uebernommen: boolean;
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
        vollerBetrag: sql<
          number | null
        >`round(coalesce(${v.raw}#>>'{web,list,totalGrossAmount}', ${v.raw}#>>'{totalPrice,totalGrossAmount}')::numeric * 100)::bigint`.mapWith(Number),
        payment: effectivePayment("lexoffice_vouchers"),
        stateAt: paymentStateAt("lexoffice_vouchers"),
        createdAt: v.createdAt,
        uebernommen: sql<boolean>`(exists (select 1 from invoices i where i.lexoffice_voucher_id = lexoffice_vouchers.id)
          or exists (select 1 from documents d where d.lexoffice_voucher_id = lexoffice_vouchers.id))`,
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
  // Die API nennt den offenen Betrag einer Ausgabe positiv, die Sicherung negativ
  Math.abs(a.openAmount) === Math.abs(b.openAmount) &&
  a.paidDate === b.paidDate &&
  a.items.length === b.items.length &&
  a.items.every((item, i) => item.type === b.items[i]!.type && item.date === b.items[i]!.date && item.amount === b.items[i]!.amount);

/** Ein teilweise offener Rest muss sich aus dem archivierten Betrag und den Zahlungen ergeben, sonst hat sich der Betrag geändert */
function restUnpassend(gross: number, payment: LegacyPayment): string | null {
  const bezahlt = Math.abs(gross) - Math.abs(payment.openAmount);
  const { mixed, settled } = legacySettlement(payment.items);
  if (payment.openAmount === 0 || mixed || settled === bezahlt) return null;
  return `Offener Betrag ${formatEuro(Math.abs(payment.openAmount))} und Zahlungen in Lexware Office passen nicht zum Betrag ${formatEuro(Math.abs(gross))} in Haben; vermutlich wurde der Beleg dort geändert.`;
}

/** Hat sich seit dem Stand in Haben der Betrag geändert? Die Belegliste beider Wege nennt ihn; ein stornierter Beleg zählt nicht. */
function betragGeaendert(item: LexVoucherListItem, bekannt: BekannterBeleg, ausSicherung: boolean): string | null {
  if (item.totalAmount == null || item.voucherStatus === "voided") return null;
  const jetzt = Math.abs(lexToCents(item.totalAmount));
  // Ob die Liste bei einer Schlussrechnung das volle Brutto nennt, ist nicht dokumentiert: Beides gilt als unverändert
  if ([bekannt.gross, bekannt.vollerBetrag ?? bekannt.gross].some((betrag) => Math.abs(betrag) === jetzt)) return null;
  if (!(ausSicherung || Date.parse(item.updatedDate ?? "") > bekannt.standVom.getTime())) return null;
  return `Betrag in Lexware Office jetzt ${formatEuro(jetzt)} statt ${formatEuro(Math.abs(bekannt.gross))}.`;
}

type Lauf = {
  actor: string;
  importId: string;
  client: LexofficeSource;
  categories: Map<string, string>;
  progress: LexofficeImportProgress;
  listeVom: Date;
};
type Eintrag = LexVoucherListItem & { voucherType: string };

/** Was Haben nicht übernimmt, nennt der Lauf nur: jede Änderung nach dem Buchen in Haben und einen geänderten Betrag */
function nenne({ progress }: Lauf, item: Eintrag, bekannt: BekannterBeleg, was: string): false {
  const message = `${was} In Haben ${bekannt.uebernommen ? "ist er schon gebucht und bleibt" : "bleibt er"} unverändert, bitte prüfen.`;
  progress.nurGenannt = [...(progress.nurGenannt ?? []), { lexofficeId: item.id, number: item.voucherNumber ?? "", message }];
  return false;
}

/** Zieht einen schon archivierten Beleg nach; true, wenn sich etwas geändert hat */
export async function zieheNach(lauf: Lauf, item: Eintrag, bekannt: BekannterBeleg): Promise<boolean> {
  const { actor, importId, client } = lauf;
  const sicherungVom = client.standVom?.(item.id);
  const asOf = sicherungVom ? new Date(Math.min(Date.parse(sicherungVom), lauf.listeVom.getTime())) : lauf.listeVom;
  // Ohne Status ist es ein Beleg, den das Skript nicht laden konnte; eine ältere Sicherung sagt nichts über den Stand danach
  if (!item.voucherStatus || asOf <= bekannt.standVom) return false;
  if (bekannt.status === "unchecked") {
    if (item.voucherStatus === "unchecked") return false;
    if (bekannt.uebernommen) return nenne(lauf, item, bekannt, "In Lexware Office ist der Beleg inzwischen geprüft und gebucht.");
    return importVoucher(actor, importId, client, listedVoucher(item), lauf.categories, lauf.progress, bekannt.id);
  }
  if (!sicherungVom && !vielleichtGeaendert(item, bekannt)) return false;
  const betrag = betragGeaendert(item, bekannt, sicherungVom !== undefined);
  if (betrag) return nenne(lauf, item, bekannt, betrag);

  const antwort = storableText(await client.payments(item.id));
  const status = ohneFaelligkeit(antwort?.voucherStatus ?? item.voucherStatus);
  // Ohne Zahlungsdaten bleibt der Status; offen ist dann alles oder nichts, wie legacyOpenAt es rechnet
  const offen = ["open", "sepadebit"].includes(status) ? bekannt.gross : 0;
  const payment: LegacyPayment = antwort ? mapPayments(antwort) : { status: "", openAmount: offen, paidDate: null, items: [] };
  const gleich = antwort ? gleicherStand(payment, bekannt.payment) : true;
  if (gleich && status === ohneFaelligkeit(bekannt.status)) return false;
  if (bekannt.uebernommen) return nenne(lauf, item, bekannt, `In Lexware Office sind vom Beleg jetzt ${formatEuro(Math.abs(payment.openAmount))} offen.`);
  const rest = restUnpassend(bekannt.gross, payment);
  if (rest) return nenne(lauf, item, bekannt, rest);
  await withActor(actor, async (tx) => {
    await sperreUngebuchte(tx, bekannt.id);
    await tx
      .insert(schema.legacyPaymentStates)
      .values({ voucherId: bekannt.id, importId, asOf, status, payment, paymentIds: [], raw: { liste: item, zahlungen: antwort } })
      .onConflictDoNothing();
  });
  return true;
}
