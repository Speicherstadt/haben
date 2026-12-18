import { regelbesteuertVorWechsel } from "@haben/core";
import { inArray } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { kleinunternehmerStand } from "../stammdaten/index.ts";
import { bloecke } from "./euer-journal-buchungen.ts";

type Leistung = { id: string; belegdatum: string; leistungVon: string | null; leistungBis: string | null; correctsId: string | null };

/** Die Rechnungen `ids` und, über `correctsId`, ihre Originale */
async function mitOriginalen(q: Db | Tx, ids: string[], bekannt = new Map<string, Leistung>()): Promise<Map<string, Leistung>> {
  const neu = [...new Set(ids)].filter((id) => !bekannt.has(id));
  if (neu.length === 0) return bekannt;
  const i = schema.invoices;
  for (const block of bloecke(neu))
    for (const r of await q
      .select({ id: i.id, belegdatum: i.issueDate, leistungVon: i.serviceFrom, leistungBis: i.serviceTo, correctsId: i.correctsId })
      .from(i)
      .where(inArray(i.id, block)))
      bekannt.set(r.id, r);
  return mitOriginalen(
    q,
    neu.flatMap((id) => bekannt.get(id)?.correctsId ?? []),
    bekannt,
  );
}

function original(id: string, rechnungen: Map<string, Leistung>, gesehen = new Set<string>()): Leistung | undefined {
  const r = rechnungen.get(id);
  if (!r?.correctsId || gesehen.has(id)) return r;
  gesehen.add(id);
  return original(r.correctsId, rechnungen, gesehen) ?? r;
}

/**
 * Welche der Rechnungen `ids`, im Jahr `zahlungsjahr` als Kleinunternehmer bezahlt, eine Leistung aus einem Jahr vor dem
 * Wechsel zum Kleinunternehmer betreffen (`regelbesteuertVorWechsel`, #2938). Storno und Korrektur folgen ihrem Original
 * (Abschn. 19.7 Abs. 8 UStAE). Für die Zeilen der EÜR (euer-journal.ts) und Zeile 13 (jahreserklaerung/euer-ku.ts).
 */
export async function rechnungenVorWechsel(ids: string[], zahlungsjahr: number, q: Db | Tx = db): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const stand = await kleinunternehmerStand(q);
  const rechnungen = await mitOriginalen(q, ids);
  return new Set(
    ids.filter((id) => {
      const leistung = original(id, rechnungen);
      return leistung !== undefined && regelbesteuertVorWechsel(stand, leistung, zahlungsjahr);
    }),
  );
}
