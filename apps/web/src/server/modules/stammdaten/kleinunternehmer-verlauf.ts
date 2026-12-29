import { firmaBeimBezug, kalenderjahr, kalenderjahrZeitraum, kleinunternehmerAm, type KleinunternehmerStand, kleinunternehmerVerlauf } from "@haben/core";
import { ne } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { lastDayOfMonth, loadCompany } from "./company.ts";

/**
 * Kleinunternehmer an einem Tag. Liefert eine Funktion Datum (JJJJ-MM-TT, deutsche Zeit) → Status am Ende dieses Tages;
 * vor dem ersten Eintrag gilt der erste bekannte fachlich gespeicherte Stand. Unbenutzte technische Vorgaben zählen nicht
 * als Regelbesteuerung. Einschalten geht nur, solange im Jahr nichts gebucht ist (auswertungen/settings-guard.ts),
 * ausschalten jederzeit, mit einem früheren Tag nur, solange ab ihm nichts festgehalten ist (regelbesteuerung-ab.ts).
 *
 * Für alles, was frühere Zeiträume betrifft: Wer zum Jahreswechsel auf Kleinunternehmer umstellt, schuldet die
 * Voranmeldung für Dezember und die Umsatzsteuererklärung des Vorjahres trotzdem.
 */
export async function kleinunternehmerHistory(q: Db | Tx = db): Promise<(date: string) => boolean> {
  const stand = await kleinunternehmerStand(q);
  return (date) => kleinunternehmerAm(stand, date);
}

/** In der Reihenfolge des Speicherns: Eine Berichtigung kann einen früheren wie einen späteren Tag nennen (#2843). */
export async function kleinunternehmerStand(q: Db | Tx = db): Promise<KleinunternehmerStand> {
  const changes = schema.kleinunternehmerChanges;
  const rows = await q.select().from(changes).where(ne(changes.source, "reset")).orderBy(changes.id);
  const aenderungen = rows.map(({ effectiveDate: date, kleinunternehmer: value, explicitDate }) =>
    explicitDate ? { date, value, ab: true } : { date, value },
  );
  return { aenderungen, aktuell: (await loadCompany(q)).kleinunternehmer };
}

/** Die Firma für Vorsteuerabzug und Prüfung eines Belegs: Kleinunternehmer nach dem Stand am Tag seiner Leistung (firmaBeimBezug) */
export async function firmaDesBelegs<F extends { kleinunternehmer: boolean }>(q: Db | Tx, firma: F, beleg: Parameters<typeof firmaBeimBezug>[2]): Promise<F> {
  return firmaBeimBezug(firma, await kleinunternehmerStand(q), beleg);
}

/** Kleinunternehmer in einem Voranmeldungszeitraum: Stand am Monatsende */
export async function kleinunternehmerForMonth(year: number, month: number, q: Db | Tx = db): Promise<boolean> {
  return (await kleinunternehmerHistory(q))(lastDayOfMonth(year, month));
}

/** Kleinunternehmer am Ende eines Jahres: dann für das ganze Jahr (einschalten geht nur vor der ersten Buchung) */
export async function kleinunternehmerForYear(year: number): Promise<boolean> {
  return (await kleinunternehmerHistory())(kalenderjahrZeitraum(year).bis);
}

/**
 * Für das Feld „Regelbesteuerung ab“ in den Firmendaten (#2772): ob es je den Kleinunternehmer gab (sonst sagt der Hinweis,
 * dass das Feld nur dann gehört, #3540), der Vorschlag 1. Januar und heute als spätester Tag.
 */
export async function regelbesteuerungAngaben(heute: string): Promise<{ warKleinunternehmer: boolean; vorschlag: string; heute: string }> {
  const verlauf = kleinunternehmerVerlauf(await kleinunternehmerStand());
  return { warKleinunternehmer: verlauf.some((a) => a.value), vorschlag: kalenderjahrZeitraum(kalenderjahr(heute)).von, heute };
}
