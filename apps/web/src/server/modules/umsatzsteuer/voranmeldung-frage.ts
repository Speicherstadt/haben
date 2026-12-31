import { type JournalKennzahlen, periodKey, periodRange, STEUERFREI_NACH_LEISTUNG } from "@haben/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { BetroffeneVoranmeldung } from "../../../lib/voranmeldung-frage.ts";
import { mitPruefungVorAbschluss } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { VoranmeldungFrage } from "../buchhaltung/index.ts";
import { invoiceTaxReader } from "../rechnungen/index.ts";
import { nachLeistungstag } from "./umsaetze-nach-leistung.ts";
import { kennzahlenAusDemJournal } from "./vat-journal.ts";

/*
 * Ändert eine Buchung die Kennzahlen einer abgegebenen oder vermerkten Voranmeldung, fragt Haben vorher nach (#4413). Geprüft
 * wird am Ende der Transaktion, an den Buchungen, die sie geschrieben hat: So zählen Kontenrahmen, Ist und Soll, § 13b und
 * Leistungsdatum genau wie in der Voranmeldung, und ein Beleg ohne Umsatzsteuer fragt nicht. Ohne Bestätigung wird alles
 * zurückgerollt. Gebucht werden darf immer; REST-API, KI-Assistenten und automatische Läufe fragen nicht.
 */

/** Buchungen dieser Transaktion: now() ist ihr Beginn und zugleich der Standardwert von created_at */
const NEU = sql`${schema.journalEntries.createdAt} = now()`;

/** Tage, an denen die neuen Buchungen zählen können: Datum, Leistungstag einer direkten Einnahme und der einer Rechnung (Kz 43 und 48) */
async function neueTage(tx: Tx): Promise<string[]> {
  const { journalEntries: e, allocations: a, invoices: i } = schema;
  const rows = await tx
    .selectDistinct({ tag: sql<string>`unnest(array_remove(array[${e.date}, ${a.serviceDate}, ${i.serviceDate}], null))::text` })
    .from(e)
    .leftJoin(a, and(eq(e.sourceType, "allocation"), eq(a.id, e.sourceId)))
    .leftJoin(i, and(eq(e.sourceType, "invoice"), eq(i.id, e.sourceId)))
    .where(NEU);
  return rows.map((r) => r.tag);
}

/** Neue Rechnungen, deren Umsatz nicht das Journal meldet, sondern der Leistungstag (umsaetze-nach-leistung.ts) */
async function neueNachLeistung(tx: Tx): Promise<Set<string>> {
  const { journalEntries: e, invoices: i } = schema;
  const rows = await tx
    .selectDistinct({ id: i.id })
    .from(e)
    .innerJoin(i, and(eq(e.sourceType, "invoice"), eq(i.id, e.sourceId)))
    .where(and(NEU, inArray(i.taxTreatment, [...STEUERFREI_NACH_LEISTUNG, "kleinunternehmer"])));
  return new Set(rows.map((r) => r.id));
}

/** Kz 50 wiederholt nur, was Kz 81, 86 und 87 schon mindern; „steuerfrei“ steht in keiner Kennzahl */
const aendertKennzahl = ({ kz50: _, steuerfrei: __, ...gemeldet }: JournalKennzahlen) => Object.values(gemeldet).some((betrag) => betrag !== 0);

/** Abgegebene Voranmeldungen, deren Kennzahlen die Buchungen dieser Transaktion ändern */
async function betroffeneVoranmeldungen(tx: Tx): Promise<BetroffeneVoranmeldung[]> {
  const r = schema.vatReturns;
  const abgegeben = await tx.selectDistinct({ year: r.year, month: r.month }).from(r).where(eq(r.status, "sent")).orderBy(r.year, r.month);
  if (abgegeben.length === 0) return [];
  const tage = await neueTage(tx);
  const getroffen = abgegeben.filter((period) => {
    const { start, end } = periodRange(period);
    return tage.some((tag) => tag >= start && tag < end);
  });
  if (getroffen.length === 0) return [];
  const nachLeistung = await neueNachLeistung(tx);
  const { modeForYear } = invoiceTaxReader(tx);
  const betroffen: BetroffeneVoranmeldung[] = [];
  for (const period of getroffen) {
    const versteuerung = await modeForYear(period.year);
    const { kennzahlen: k, zahlungsanteil, anzahlungsanteil } = await kennzahlenAusDemJournal(period, versteuerung, tx, NEU);
    const heraus = versteuerung === "ist" ? zahlungsanteil : anzahlungsanteil;
    k.kz43 -= heraus.kz43;
    k.kz48 += (await nachLeistungstag(period, nachLeistung, tx)) - heraus.kz48;
    if (!aendertKennzahl(k)) continue;
    betroffen.push({
      ...period,
      umsatzsteuer: k.tax81 + k.tax86 + k.kz47 + k.kz85 + k.tax89 + k.tax93 - k.kz67 - k.kz61,
      vorsteuer: k.kz66 + k.kz62,
    });
  }
  return betroffen;
}

/**
 * Bucht mit `work`. Trifft eine Transaktion darin eine abgegebene Voranmeldung, deren Zeitraum (periodKey) nicht in `bestaetigt`
 * steht, wirft sie VoranmeldungFrage, und von ihr bleibt nichts.
 */
export function mitVoranmeldungPruefung<T>(bestaetigt: readonly string[] | undefined, work: () => Promise<T>): Promise<T> {
  return mitPruefungVorAbschluss(async (tx) => {
    const betroffen = await betroffeneVoranmeldungen(tx);
    if (betroffen.some((period) => !bestaetigt?.includes(periodKey(period)))) throw new VoranmeldungFrage(betroffen);
  }, work);
}

/** Wie mitVoranmeldungPruefung, für Server Functions: Statt des Fehlers kommt die Rückfrage zurück, die die Oberfläche stellt */
export async function mitVoranmeldungFrage<T>(
  bestaetigt: readonly string[] | undefined,
  work: () => Promise<T>,
): Promise<T | { status: "voranmeldung"; betroffen: BetroffeneVoranmeldung[] }> {
  try {
    return await mitVoranmeldungPruefung(bestaetigt, work);
  } catch (error) {
    if (!(error instanceof VoranmeldungFrage)) throw error;
    return { status: "voranmeldung", betroffen: error.betroffen };
  }
}
