import { erloesGegenVortrag, VORTRAG_NACHGEBUCHT, vorgetrageneRechnung, vortragOhneRechnung, type Kontenrahmen, type VortragsHinweis } from "@haben/core";
import { inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { externalSettlementLinks } from "./import-zahlungsbezuege.ts";
import { offenerSaldo, rechnungsAnteile, type Rechnungskosten } from "./euer-journal-anteile.ts";
import { bloecke, buchungen, istImportVortrag, offenerPosten, type Buchung, type Zeile } from "./euer-journal-buchungen.ts";

export interface ImportAnteil {
  kontenrahmen: Kontenrahmen;
  zeilen: Zeile[];
  anteil: number[];
  kosten?: ReturnType<Rechnungskosten["get"]>;
  /** Die Rechnung ist nur vorgetragen: Ihre Zahlung zählt nicht oder womöglich doppelt */
  hinweis?: VortragsHinweis;
}

/** Zeilen, nach denen die Zahlung auf eine nur vorgetragene Rechnung zählt; `nachgebucht`: Das Jahr bucht Erlöse gegen den Vortrag */
function vortragsAnteil(b: Buchung, nachgebucht: boolean): Pick<ImportAnteil, "zeilen" | "hinweis"> {
  const zeilen = vorgetrageneRechnung(b.kontenrahmen, b.zeilen);
  if (!zeilen) return { zeilen: [], hinweis: vortragOhneRechnung(b.kontenrahmen, b.date, b.zeilen) };
  return { zeilen, hinweis: nachgebucht ? VORTRAG_NACHGEBUCHT : undefined };
}

/** Explizite Zahlungsbezüge derselben Quelle; weder Belegnummer noch Importdatum begründen einen Zufluss (§ 11 EStG). */
export async function importAnteile(q: Db | Tx, jahr: Buchung[], mitKostenstellen = false): Promise<Map<string, ImportAnteil>> {
  const result = new Map<string, ImportAnteil>();
  const importe = jahr.filter((b) => b.sourceType === "import");
  const nachgebucht = importe.reduce((summe, b) => summe + erloesGegenVortrag(b.kontenrahmen, b.zeilen), 0) !== 0;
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
  for (const [id, ids] of payments) {
    const original = entries.get(id)!;
    const kr = original.kontenrahmen;
    const { zeilen, hinweis } = istImportVortrag(original)
      ? vortragsAnteil(original, nachgebucht)
      : { zeilen: original.zeilen.filter((z) => !offenerPosten(kr, z)) };
    const ausgleiche = ids
      .map((id) => entries.get(id)!)
      .sort((a, b) => a.date.localeCompare(b.date) || externalIds.get(a.id)!.localeCompare(externalIds.get(b.id)!));
    const kosten: Rechnungskosten | undefined = mitKostenstellen ? new Map() : undefined;
    const anteile = rechnungsAnteile(kr, zeilen, offenerSaldo(original), ausgleiche, [], kosten);
    for (const [paymentId, anteil] of anteile) result.set(paymentId, { kontenrahmen: kr, zeilen, anteil, kosten: kosten?.get(paymentId), hinweis });
  }
  return result;
}
