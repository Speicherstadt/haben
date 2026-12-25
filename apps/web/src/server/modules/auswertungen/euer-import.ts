import {
  hoechstens,
  istForderungskonto,
  kalenderjahr,
  nachbuchungGegenVortrag,
  ohneNachbuchung,
  VORTRAG_NACHGEBUCHT,
  vorgetrageneRechnung,
  vortragOhneRechnung,
  type Cents,
  type Kontenrahmen,
  type Nachbuchung,
  type VortragsHinweis,
} from "@haben/core";
import { inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { ersteZahlung, gegenSaldenvortrag } from "./euer-import-steuer.ts";
import { externalSettlementLinks } from "./import-zahlungsbezuege.ts";
import { offenerSaldo, rechnungsAnteile, type Rechnungskosten } from "./euer-journal-anteile.ts";
import { bloecke, buchungen, istImportVortrag, offenerPosten, type Buchung, type Zeile } from "./euer-journal-buchungen.ts";

export interface ImportAnteil {
  kontenrahmen: Kontenrahmen;
  zeilen: Zeile[];
  anteil: number[];
  kosten?: ReturnType<Rechnungskosten["get"]>;
  /** Die Rechnung ist nur vorgetragen: Ihre Zahlung zählt nicht oder womöglich doppelt. Auch an der Nachbuchung selbst */
  hinweis?: VortragsHinweis;
  /** Teil der Zahlung, den das Journal schon gegen den Saldenvortrag nachgebucht hat; er fehlt in `anteil` */
  nachgebucht?: Cents;
}

/** Zahlung des Jahres auf eine vorgetragene Forderung; `erkannt`: Der Vortrag nennt die Rechnung, ihre Zahlung zählt */
interface Vortragszahlung {
  id: string;
  betrag: Cents;
  vortragVom: string;
  erkannt: boolean;
}

const summe = (teile: readonly Nachbuchung[]): Nachbuchung => ({
  erloes: teile.reduce((s, n) => s + n.erloes, 0),
  steuer: teile.reduce((s, n) => s + n.steuer, 0),
});

/** Ob vor dem Jahr dieses Tages schon eine Zahlung auf eine vorgetragene Rechnung gezählt hat; später nachgebucht zählt sie doppelt */
async function frueherGezaehlt(q: Db | Tx, tag: string): Promise<boolean> {
  const vortraege = (await gegenSaldenvortrag(q)).filter((b) => istImportVortrag(b) && vorgetrageneRechnung(b.kontenrahmen, b.zeilen));
  const bezahlt = await ersteZahlung(
    q,
    vortraege.map((b) => b.id),
  );
  return [...bezahlt.values()].some((datum) => kalenderjahr(datum) < kalenderjahr(tag));
}

/**
 * Zieht von den Zahlungen eines Jahres auf vorgetragene Rechnungen ab, was das Journal im selben Jahr nachgebucht hat, die älteste
 * Zahlung zuerst: So zählt jede Rechnung einmal, ob die Kanzlei sie nachbucht oder nicht. Zu welcher Rechnung eine Nachbuchung
 * gehört, sagt das Journal nicht; für die Summe ist es gleich. Erlöse bis zum Tag des Vortrags gehören als Erfolgssummen zur
 * Eröffnung, von ihnen geht nichts ab. Was übrig bleibt, nennt der Hinweis.
 */
async function nachbuchungenAbziehen(q: Db | Tx, result: Map<string, ImportAnteil>, importe: readonly Buchung[], zahlungen: readonly Vortragszahlung[]) {
  const nachbuchungen = importe.map((b) => ({ b, date: b.date, ...nachbuchungGegenVortrag(b.kontenrahmen, b.zeilen) })).filter((n) => n.erloes !== 0);
  if (nachbuchungen.length === 0) return;
  const eroeffnung = zahlungen.map((z) => z.vortragVom).sort()[0];
  if (eroeffnung === undefined) {
    if (summe(nachbuchungen).erloes !== 0 && (await frueherGezaehlt(q, nachbuchungen[0]!.date)))
      for (const { b } of nachbuchungen) result.set(b.id, { kontenrahmen: b.kontenrahmen, zeilen: [], anteil: [], hinweis: VORTRAG_NACHGEBUCHT });
    return;
  }
  // let: was noch keine Zahlung verbraucht hat
  let offen = summe(nachbuchungen.filter((n) => n.date > eroeffnung));
  const erkannt = zahlungen.filter((z) => z.erkannt);
  for (const { id } of erkannt) {
    const a = result.get(id)!;
    const rest = ohneNachbuchung(a.kontenrahmen, a.zeilen, a.anteil, offen);
    result.set(id, { ...a, anteil: rest.anteil, nachgebucht: offen.erloes + offen.steuer - rest.offen.erloes - rest.offen.steuer });
    offen = rest.offen;
  }
  // Brutto vorgetragen zählt die Zahlung nicht, wohl aber die Nachbuchung: Ohne den Abzug stünde beides in der Gegenprobe
  for (const { id, betrag } of zahlungen.filter((z) => !z.erkannt)) {
    const erloes = hoechstens(betrag, offen.erloes);
    const steuer = hoechstens(betrag - erloes, offen.steuer);
    result.set(id, { ...result.get(id)!, nachgebucht: erloes + steuer });
    offen = { erloes: offen.erloes - erloes, steuer: offen.steuer - steuer };
  }
  if (offen.erloes === 0 && nachbuchungen.every((n) => n.date > eroeffnung)) return;
  for (const { id } of erkannt) result.set(id, { ...result.get(id)!, hinweis: VORTRAG_NACHGEBUCHT });
}

/** Zeilen, nach denen die Zahlung auf eine nur vorgetragene Rechnung zählt */
function vortragsAnteil(b: Buchung): Pick<ImportAnteil, "zeilen" | "hinweis"> {
  const zeilen = vorgetrageneRechnung(b.kontenrahmen, b.zeilen);
  return zeilen ? { zeilen } : { zeilen: [], hinweis: vortragOhneRechnung(b.kontenrahmen, b.date, b.zeilen) };
}

/** Explizite Zahlungsbezüge derselben Quelle; weder Belegnummer noch Importdatum begründen einen Zufluss (§ 11 EStG). */
export async function importAnteile(q: Db | Tx, jahr: Buchung[], mitKostenstellen = false): Promise<Map<string, ImportAnteil>> {
  const result = new Map<string, ImportAnteil>();
  const importe = jahr.filter((b) => b.sourceType === "import");
  const links = await externalSettlementLinks(
    q,
    importe.map((b) => b.sourceId),
  );
  const externalIds = new Map(links.map((r) => [r.paymentId, r.externalId]));
  const payments = new Map<string, string[]>();
  for (const r of links) payments.set(r.originalId, [...(payments.get(r.originalId) ?? []), r.paymentId]);
  const entries = new Map<string, Buchung>();
  for (const block of bloecke([...new Set([...payments.keys(), ...[...payments.values()].flat()])]))
    for (const b of await buchungen(q, inArray(schema.journalEntries.id, block), mitKostenstellen)) entries.set(b.id, b);
  const vortragszahlungen = new Map<string, Vortragszahlung>();
  for (const [id, ids] of payments) {
    const original = entries.get(id)!;
    const kr = original.kontenrahmen;
    const vortrag = istImportVortrag(original);
    const { zeilen, hinweis } = vortrag ? vortragsAnteil(original) : { zeilen: original.zeilen.filter((z) => !offenerPosten(kr, z)) };
    const ausgleiche = ids
      .map((id) => entries.get(id)!)
      .sort((a, b) => a.date.localeCompare(b.date) || externalIds.get(a.id)!.localeCompare(externalIds.get(b.id)!));
    const kosten: Rechnungskosten | undefined = mitKostenstellen ? new Map() : undefined;
    const anteile = rechnungsAnteile(kr, zeilen, offenerSaldo(original), ausgleiche, [], kosten);
    for (const [paymentId, anteil] of anteile) {
      result.set(paymentId, { kontenrahmen: kr, zeilen, anteil, kosten: kosten?.get(paymentId), hinweis });
      if (vortrag && original.zeilen.some((z) => istForderungskonto(kr, z.account)))
        vortragszahlungen.set(paymentId, {
          id: paymentId,
          betrag: -offenerSaldo(entries.get(paymentId)!),
          vortragVom: original.date,
          erkannt: hinweis === undefined,
        });
    }
  }
  await nachbuchungenAbziehen(
    q,
    result,
    importe,
    importe.flatMap((b) => vortragszahlungen.get(b.id) ?? []),
  );
  return result;
}
