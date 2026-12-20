import { type Cents, type PauschaleArt, betriebeAktiv, pauschaleMonateAusDetails, kalenderjahrZeitraum } from "@haben/core";
import { and, gte, lt, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { listBetriebe, listCostCenters } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";

export interface PauschaleZeile {
  // id und reversesId braucht nur die Storno-Auflösung; die reine Rechnung kommt ohne sie aus.
  id?: string;
  art: PauschaleArt;
  date: string;
  amount: Cents;
  details: Record<string, string | number | boolean | number[]>;
  reversesId?: string | null;
  /** Betrieb der Pauschale (#484), wenn Betriebe eingeschaltet sind: der Betrieb ihrer KOST1, sonst der Rückfall-Betrieb */
  betrieb?: string | null;
}

/** Tagespauschale im Jahr, die mit dem Arbeitszimmer zusammenfällt, und die Monate dazu */
export interface TagespauschaleAusschluss {
  betrag: Cents;
  monate: number[];
}

/**
 * Die Tagespauschale, die im Jahr mit dem Arbeitszimmer zusammenfällt. Nr. 6c Satz 3 sagt „soweit“: Wer den
 * Mittelpunkt nur einen Teil des Jahres hat, verliert die Tagespauschale nur für diese Monate. Ohne Arbeitszimmer
 * gibt es nichts auszuschließen.
 *
 * Mit `betrieb` (#484) zählt nur die Tagespauschale dieses Betriebs. Das Arbeitszimmer gilt für alle Betriebe: Nr. 6c Satz 3 ist
 * personenbezogen, die Jahrespauschale eines Betriebs schließt die Tagespauschale jedes Betriebs in diesen Monaten aus.
 *
 * Die Rechnung steht ohne Datenbank da, damit sie ohne Postgres geprüft werden kann.
 */
export function tagespauschaleAusschlussAus(rows: readonly PauschaleZeile[], betrieb?: string): TagespauschaleAusschluss {
  // Ein Storno ist eine eigene Zeile mit reversesId (reversePauschale). Die aufgehobene Buchung zählt damit so
  // wenig wie ihre Gegenzeile; sonst bliebe ein aufgehobenes Arbeitszimmer im Ausschluss stehen.
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const aktiv = rows.filter((r) => !r.reversesId && !(r.id !== undefined && aufgehoben.has(r.id)));
  const mittelpunkt = new Set(aktiv.filter((r) => r.art === "arbeitszimmer").flatMap((r) => pauschaleMonateAusDetails(r.details)));
  const betragImMonat = aktiv
    .filter((r) => r.art === "homeoffice" && (betrieb === undefined || r.betrieb === betrieb))
    .reduce((summen, r) => {
      const monat = Number(r.date.slice(5, 7));
      return summen.set(monat, (summen.get(monat) ?? 0) + r.amount);
    }, new Map<number, Cents>());
  // Nur die Monate, die wirklich zusammenfallen: Ein Arbeitszimmer-Monat ohne Tagespauschale nimmt nichts heraus
  // und gehört deshalb nicht in die Liste, die der Hinweis nennt.
  const betroffen = [...betragImMonat].filter(([monat, betrag]) => betrag > 0 && mittelpunkt.has(monat)).sort(([a], [b]) => a - b);
  return { betrag: betroffen.reduce((summe, [, betrag]) => summe + betrag, 0), monate: betroffen.map(([monat]) => monat) };
}

/** Die Pauschalen des Jahres mit dem Betrieb ihrer KOST1 (die steht an der Aufwandszeile der Buchung); ohne eingeschaltete Betriebe ohne Betrieb */
async function pauschalenDesJahres(year: number, q: Db | Tx, betrieb: string | undefined) {
  const kost1 = sql<
    string | null
  >`(select l.kost1 from journal_lines l where l.entry_id = ${schema.pauschalen.journalEntryId} and l.kost1 is not null limit 1)`;
  const rows = await q
    .select({
      id: schema.pauschalen.id,
      art: schema.pauschalen.art,
      date: schema.pauschalen.date,
      amount: schema.pauschalen.amount,
      details: schema.pauschalen.details,
      reversesId: schema.pauschalen.reversesId,
      kost1,
    })
    .from(schema.pauschalen)
    .where(and(gte(schema.pauschalen.date, kalenderjahrZeitraum(year).von), lt(schema.pauschalen.date, kalenderjahrZeitraum(year + 1).von)));
  if (betrieb === undefined || !betriebeAktiv(await loadCompany(q))) return rows.map((r) => ({ ...r, betrieb: undefined }));
  const rueckfall = (await listBetriebe(q)).find((b) => b.isFallback)?.id;
  const betriebJeKennung = new Map((await listCostCenters(q)).flatMap((k) => (k.dimension === "kost1" && k.betriebId ? [[k.code, k.betriebId] as const] : [])));
  return rows.map((r) => ({ ...r, betrieb: (r.kost1 && betriebJeKennung.get(r.kost1)) || rueckfall }));
}

/**
 * Liest die Pauschalen des Jahres und rechnet den Ausschluss; mit `betrieb` (#484) nur für die Tagespauschale dieses Betriebs, ohne
 * eingeschaltete Betriebe für alle
 */
export async function tagespauschaleAusschluss(year: number, betrieb?: string, q: Db | Tx = db): Promise<TagespauschaleAusschluss> {
  const rows = await pauschalenDesJahres(year, q, betrieb);
  return tagespauschaleAusschlussAus(rows, rows[0]?.betrieb === undefined ? undefined : betrieb);
}

/** Betrag der gebuchten Jahrespauschale eines Jahres nach Storno (0, wenn keine gebucht ist); mit `betrieb` (#484) nur die dieses Betriebs */
export async function jahrespauschaleBetrag(year: number, betrieb?: string, q: Db | Tx = db): Promise<Cents> {
  const rows = await pauschalenDesJahres(year, q, betrieb);
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const gilt = (r: (typeof rows)[number]) => r.betrieb === undefined || r.betrieb === betrieb;
  return rows.filter((r) => r.art === "arbeitszimmer" && !r.reversesId && !aufgehoben.has(r.id) && gilt(r)).reduce((sum, r) => sum + r.amount, 0);
}
