import { formatEuro, gewinnanteile, privatSeite, type Cents } from "@haben/core";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { gleicheTeileFestschreiben, loadCompany } from "../stammdaten/index.ts";

/**
 * Einlagen und Entnahmen je Gesellschafter auf allen Privatkonten (privatSeite). Ohne Beteiligtennummer (null) stehen etwa
 * Buchungen aus dem Import, manuelle Buchungen und privat bezahlte Belege.
 */
async function privateBewegungen(year: number, q: Db | Tx) {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const reihen = await q
    .select({ number: e.gbrPartnerNumber, kontenrahmen: e.kontenrahmen, konto: l.account, saldo: sql<string>`sum(${l.debit} - ${l.credit})` })
    .from(e)
    .innerJoin(l, eq(e.id, l.entryId))
    .where(and(gte(e.date, `${year}-01-01`), lt(e.date, `${year + 1}-01-01`)))
    .groupBy(e.gbrPartnerNumber, e.kontenrahmen, l.account);
  const bewegungen = new Map<number | null, { einlagen: Cents; entnahmen: Cents }>();
  for (const reihe of reihen) {
    const seite = privatSeite(reihe.kontenrahmen, reihe.konto);
    if (!seite) continue;
    const summe = bewegungen.get(reihe.number) ?? { einlagen: 0, entnahmen: 0 };
    if (seite === "einlage") summe.einlagen -= Number(reihe.saldo);
    else summe.entnahmen += Number(reihe.saldo);
    bewegungen.set(reihe.number, summe);
  }
  return bewegungen;
}

/** Anteil am Gesamthandsgewinn nach § 709 Abs. 3 BGB als Grundlage der Feststellung nach § 180 Abs. 1 Satz 1 Nr. 2 Buchst. a AO. */
export async function gbrReport(year: number, gewinn: Cents, q: Db | Tx = db) {
  const p = schema.gbrPartners;
  const s = schema.gbrShares;
  const [beteiligte, bewegungen] = await Promise.all([
    q
      .select({ number: p.id, name: p.name, gewicht: s.weight })
      .from(p)
      .leftJoin(s, and(eq(s.partnerNumber, p.id), eq(s.year, year)))
      .orderBy(p.id),
    privateBewegungen(year, q),
  ]);
  const gewichte = beteiligte.map(({ gewicht }) => gewicht ?? 0);
  const gewichtSumme = gewichte.reduce((summe, gewicht) => summe + gewicht, 0);
  const ergebnisse = gewichtSumme > 0 ? gewinnanteile(gewinn, gewichte) : [];
  const leer = { einlagen: 0, entnahmen: 0 };
  const rows = beteiligte.map((p, i) => ({
    ...p,
    gewinnanteil: p.gewicht === null ? null : (ergebnisse[i] ?? null),
    ...(bewegungen.get(p.number) ?? leer),
  }));
  return { year, gewinn, gewichtSumme, rows, ohneZuordnung: bewegungen.get(null) ?? leer };
}

export type GbrReport = Awaited<ReturnType<typeof gbrReport>>;

/*
 * Abgegebenes Jahr (#639): Die GbR schließt in Haben kein Jahr ab. Wie die gerechneten Zahlen der EÜR hält deshalb der
 * Vermerk der Anlage EÜR die Feststellung fest (annual_submissions.figures.feststellung, vermerk.ts). Spätere Änderungen
 * an Schlüssel oder Gesellschaftern sperrt nichts; die Seite nennt die Abweichung, das Jahresarchiv legt den abgegebenen
 * Stand ab.
 */

/**
 * Im Vermerk der Anlage EÜR einer GbR: Schlüssel festschreiben, Feststellung mit dem Gewinn laut Protokoll für figures.
 * Mit weniger als zwei Gesellschaftern gibt es keinen Schlüssel und nichts, was als abgegeben gelten kann; die Seite und
 * das Archiv zeigen dann wie bei Vermerken von vor #639 den heutigen Stand.
 */
export async function feststellungFestschreiben(tx: Tx, year: number, gewinn: Cents): Promise<{ feststellung?: GbrReport }> {
  if ((await loadCompany(tx)).rechtsform !== "gbr") return {};
  await gleicheTeileFestschreiben(tx, year);
  const feststellung = await gbrReport(year, gewinn, tx);
  return feststellung.gewichtSumme > 0 ? { feststellung } : {};
}

/** Die Feststellung, wie sie beim Vermerk der Anlage EÜR stand, oder null */
export async function abgegebeneFeststellung(year: number): Promise<{ filedOn: string; feststellung: GbrReport } | null> {
  const a = schema.annualSubmissions;
  const [vermerk] = await db
    .select({ filedOn: a.filedOn, figures: a.figures })
    .from(a)
    .where(and(eq(a.form, "euer"), eq(a.year, year), eq(a.kind, "vermerk")));
  const feststellung = vermerk?.figures.feststellung as GbrReport | undefined;
  return vermerk?.filedOn && feststellung ? { filedOn: vermerk.filedOn, feststellung } : null;
}

const anteil = (row: GbrReport["rows"][number] | undefined, summe: number) => (row?.gewicht == null ? "–" : `${row.gewicht}/${summe}`);
const euro = (cents: Cents | null | undefined) => (cents == null ? "–" : formatEuro(cents));

/** Je Gesellschafter mit Anteil eine Zeile, wo Anteil, Gewinnanteil oder Name heute anders sind als abgegeben */
export function feststellungAbweichungen(abgegeben: GbrReport, heute: GbrReport): string[] {
  const vorher = new Map(abgegeben.rows.map((row) => [row.number, row]));
  const jetzt = new Map(heute.rows.map((row) => [row.number, row]));
  const nummern = [...new Set([...vorher.keys(), ...jetzt.keys()])].sort((a, b) => a - b);
  return nummern.flatMap((nummer) => {
    const a = vorher.get(nummer);
    const h = jetzt.get(nummer);
    if (a?.gewicht == null && h?.gewicht == null) return [];
    const teile: string[] = [];
    const gleicherAnteil = a?.gewicht != null && h?.gewicht != null && a.gewicht * heute.gewichtSumme === h.gewicht * abgegeben.gewichtSumme;
    if (!gleicherAnteil) teile.push(`Anteil ${anteil(h, heute.gewichtSumme)} statt ${anteil(a, abgegeben.gewichtSumme)}`);
    if (h?.gewinnanteil !== a?.gewinnanteil) teile.push(`Gewinnanteil ${euro(h?.gewinnanteil)} statt ${euro(a?.gewinnanteil)}`);
    if (a && h && a.name !== h.name) teile.push(`Name ${h.name} statt ${a.name}`);
    return teile.length > 0 ? [`${nummer} · ${h?.name ?? a?.name}: ${teile.join(", ")}`] : [];
  });
}

/** Feststellung für die Seite: heutiger Stand, dazu Tag des Vermerks und Abweichungen vom abgegebenen Stand */
export async function gbrFeststellung(year: number, gewinn: Cents) {
  const [report, abgegeben] = await Promise.all([gbrReport(year, gewinn), abgegebeneFeststellung(year)]);
  return {
    ...report,
    abgegeben: abgegeben ? { filedOn: abgegeben.filedOn } : null,
    abweichungen: abgegeben ? feststellungAbweichungen(abgegeben.feststellung, report) : [],
  };
}
