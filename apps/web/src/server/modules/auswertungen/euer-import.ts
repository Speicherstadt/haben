import { ACCOUNTS, datumDeutsch, euerZuordnung, isSaldenvortrag, istForderungskonto, type EuerLineKey, type Kontenrahmen } from "@haben/core";
import { inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { externalSettlementLinks } from "./import-zahlungsbezuege.ts";
import { offenerSaldo, rechnungsAnteile, type Rechnungskosten } from "./euer-journal-anteile.ts";
import { bloecke, buchungen, istImportVortrag, offenerPosten, ohneVorgetrageneUst, type Buchung, type Zeile } from "./euer-journal-buchungen.ts";

export interface ImportAnteil {
  kontenrahmen: Kontenrahmen;
  zeilen: Zeile[];
  anteil: number[];
  kosten?: ReturnType<Rechnungskosten["get"]>;
  /** Die Zahlung zählt nicht, weil ihr Saldenvortrag weder Erlös noch Aufwand erkennen lässt; mit der betroffenen Zeile */
  hinweis?: { text: string; zeile: EuerLineKey };
}

/**
 * Eine offene Rechnung, die das übernommene Journal nur vorträgt (Forderung an 9000 und Umsatzsteuer), mit den Zeilen ihrer
 * ursprünglichen Buchung: 9000 steht für den Erlös. Die Zahlung ist im Jahr des Zuflusses ganz Betriebseinnahme (§ 11 Abs. 1
 * Satz 1 EStG), netto in Zeile 15 und die Steuer in Zeile 17 (Anleitung zur Anlage EÜR 2026). Nur wenn die Steuer genau einem
 * Satz entspricht, gehört das ganze Netto in Zeile 15; sonst null, denn ein steuerfreier Teil stünde in Zeile 16.
 */
function vorgetrageneRechnung(b: Buchung): Zeile[] | null {
  const kr = b.kontenrahmen;
  const zeilen = b.zeilen.filter((z) => !offenerPosten(kr, z));
  const vortrag = zeilen.filter((z) => isSaldenvortrag(z.account));
  const steuer = zeilen.filter((z) => euerZuordnung(kr, z.account, "importZahlung") === "vereinnahmteUst");
  if (vortrag.length + steuer.length < zeilen.length) return null;
  const haben = (liste: Zeile[]) => liste.reduce((s, z) => s + z.credit - z.debit, 0);
  const [netto, ust] = [haben(vortrag), haben(steuer)];
  // Ein Cent gilt als Rundung, wie in der Verprobung der Umsatzsteuer
  const satz = ust === 0 ? undefined : ([1900, 700] as const).find((s) => Math.abs(netto * s - ust * 10_000) <= 10_000);
  return satz ? zeilen.map((z) => (isSaldenvortrag(z.account) ? { ...z, account: ACCOUNTS[kr].erloese[satz] } : z)) : null;
}

/** Hinweis zu Zahlungen auf einen Vortrag ohne erkennbaren Erlös bzw. Aufwand, je Stichtag derselbe Text */
function vortragOhneErloes(b: Buchung): ImportAnteil["hinweis"] {
  const forderung = b.zeilen.some((z) => istForderungskonto(b.kontenrahmen, z.account));
  const [posten, art, inhalt] = forderung ? ["Forderungen", "Einnahme", "Erlös und Umsatzsteuer"] : ["Verbindlichkeiten", "Ausgabe", "Aufwand und Vorsteuer"];
  return {
    text: `Zahlungen auf ${posten} aus dem Saldenvortrag vom ${datumDeutsch(b.date)} zählen nicht als ${art}: ${inhalt} lassen sich aus ihm nicht bestimmen. Kläre die Beträge mit deiner Steuerberatung.`,
    // Zeilen, die auch mit 0 € in der EÜR stehen (euer.ts): Sonst fehlte der Hinweis dort
    zeile: forderung ? "einnahmenSteuerpflichtig" : "vorsteuer",
  };
}

/** Explizite Zahlungsbezüge derselben Quelle; weder Belegnummer noch Importdatum begründen einen Zufluss (§ 11 EStG). */
export async function importAnteile(q: Db | Tx, jahr: Buchung[], mitKostenstellen = false): Promise<Map<string, ImportAnteil>> {
  const result = new Map<string, ImportAnteil>();
  const links = await externalSettlementLinks(
    q,
    jahr.filter((b) => b.sourceType === "import").map((b) => b.sourceId),
  );
  const externalIds = new Map(links.map((r) => [r.paymentId, r.externalId]));
  const payments = new Map<string, string[]>();
  for (const r of links) payments.set(r.originalId, [...(payments.get(r.originalId) ?? []), r.paymentId]);
  const entries = new Map<string, Buchung>();
  for (const block of bloecke([...new Set([...payments.keys(), ...[...payments.values()].flat()])]))
    for (const b of await buchungen(q, inArray(schema.journalEntries.id, block), mitKostenstellen)) entries.set(b.id, b);
  for (const [id, ids] of payments) {
    const original = entries.get(id)!;
    const kr = original.kontenrahmen;
    const rechnung = istImportVortrag(original) ? vorgetrageneRechnung(original) : null;
    const hinweis = istImportVortrag(original) && !rechnung ? vortragOhneErloes(original) : undefined;
    const zeilen = rechnung ?? ohneVorgetrageneUst(original).filter((z) => !offenerPosten(kr, z));
    const ausgleiche = ids
      .map((id) => entries.get(id)!)
      .sort((a, b) => a.date.localeCompare(b.date) || externalIds.get(a.id)!.localeCompare(externalIds.get(b.id)!));
    const kosten: Rechnungskosten | undefined = mitKostenstellen ? new Map() : undefined;
    const anteile = rechnungsAnteile(kr, zeilen, offenerSaldo(original), ausgleiche, [], kosten);
    for (const [paymentId, anteil] of anteile) result.set(paymentId, { kontenrahmen: kr, zeilen, anteil, kosten: kosten?.get(paymentId), hinweis });
  }
  return result;
}
