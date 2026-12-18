import { regelbesteuertVorWechsel } from "@haben/core";
import { inArray } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { leistungstagDerKette } from "../rechnungen/index.ts";
import { kleinunternehmerStand } from "../stammdaten/index.ts";
import { bloecke } from "./euer-journal-buchungen.ts";

type Glied = Parameters<typeof leistungstagDerKette>[0] & { id: string; correctsId: string | null };

/** Die Rechnungen `ids` und, über `correctsId`, ihre Originale, mit dem, was den Leistungstag der Kette ausmacht */
async function mitOriginalen(q: Db | Tx, ids: string[], bekannt = new Map<string, Glied>()): Promise<Map<string, Glied>> {
  const neu = [...new Set(ids)].filter((id) => !bekannt.has(id));
  if (neu.length === 0) return bekannt;
  const i = schema.invoices;
  for (const block of bloecke(neu))
    for (const r of await q
      .select({ id: i.id, kind: i.kind, issueDate: i.issueDate, serviceDate: i.serviceDate, correctsId: i.correctsId })
      .from(i)
      .where(inArray(i.id, block)))
      bekannt.set(r.id, r);
  return mitOriginalen(
    q,
    neu.flatMap((id) => bekannt.get(id)?.correctsId ?? []),
    bekannt,
  );
}

/** Anfang der Kette (Storno und Korrektur über `correctsId`); fehlt das Original, die Rechnung selbst */
function anfang(id: string, rechnungen: Map<string, Glied>, gesehen = new Set<string>()): Glied | undefined {
  const r = rechnungen.get(id);
  if (!r?.correctsId || gesehen.has(id)) return r;
  gesehen.add(id);
  return anfang(r.correctsId, rechnungen, gesehen) ?? r;
}

/**
 * Welche der Rechnungen `ids`, im Jahr `zahlungsjahr` als Kleinunternehmer bezahlt, eine Leistung aus einem Jahr vor dem
 * Wechsel zum Kleinunternehmer betreffen (`regelbesteuertVorWechsel`, #2938). Der Leistungstag ist der eingefrorene des
 * Anfangs der Kette, wie in der Voranmeldung (`leistungstagDerKette`): Eine Ersatzrechnung trägt den ihres Originals
 * (Rechnungsaustausch), Storno und Korrektur folgen dem Original (Abschn. 19.7 Abs. 8 UStAE). Für die Zeilen der EÜR
 * (euer-journal.ts) und Zeile 13 (jahreserklaerung/euer-ku.ts).
 */
export async function rechnungenVorWechsel(ids: string[], zahlungsjahr: number, q: Db | Tx = db): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const stand = await kleinunternehmerStand(q);
  const rechnungen = await mitOriginalen(q, ids);
  return new Set(
    ids.filter((id) => {
      const kette = anfang(id, rechnungen);
      return kette !== undefined && regelbesteuertVorWechsel(stand, { belegdatum: leistungstagDerKette(kette) }, zahlungsjahr);
    }),
  );
}
