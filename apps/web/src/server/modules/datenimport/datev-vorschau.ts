import {
  type Abschluss,
  type Cents,
  gewinnermittlungImJahr,
  guvArt,
  istForderungskonto,
  kalenderjahr,
  type Kontenrahmen,
  kz83WieGebucht,
  wirtschaftsjahrZu,
} from "@haben/core";
import { and, eq, gte, lt, lte, min, ne, notInArray, or, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { ledgerRangeDerFirma } from "../buchhaltung/index.ts";
import { abschlussAusJournal, abschlussHinweise } from "../jahresabschluss/index.ts";
import { type Company, loadCompany, versteuerungForYear, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import { computeVatFigures, vatFiguresContext, type VatFigures } from "../umsatzsteuer/index.ts";
import type { ExternalJournal } from "./external-schema.ts";

/*
 * Zahlen und Hinweise nach dem Buchen eines DATEV-Stapels, aus dem Journal derselben Transaktion gelesen: So rechnet die
 * Vorschau mit genau den Zeilen, die gebucht werden, und mit dem Vortrag und den Buchungen, die schon da sind.
 */

export interface GeschaeftsjahrZahlen {
  jahr: number;
  ergebnis: Cents;
  aktiva: Cents;
  passiva: Cents;
}

export interface UmsatzsteuerZahlen {
  jahr: number;
  /** Bemessungsgrundlagen Kz 81 und 86 und die Steuer darauf */
  umsatz19: Cents;
  umsatz7: Cents;
  umsatzsteuer: Cents;
  /** § 13b als Leistungsempfänger: 46/47 sonstige Leistungen aus der EU, 84/85 alle übrigen Fälle */
  kz46: Cents;
  kz47: Cents;
  kz84: Cents;
  kz85: Cents;
  vorsteuer: Cents;
  /** Zahllast (positiv) oder Erstattung (negativ) aus der gebuchten Steuer, ohne die Rundung der Voranmeldung */
  zahllast: Cents;
}

export interface StapelZahlen {
  jahre: GeschaeftsjahrZahlen[];
  umsatzsteuer: UmsatzsteuerZahlen[];
  hinweise: string[];
}

export async function stapelZahlen(tx: Tx, quellen: readonly string[], buchungen: readonly ExternalJournal[]): Promise<StapelZahlen> {
  const company = await loadCompany(tx);
  const einstellung = wirtschaftsjahrEinstellung(company);
  const geschaeftsjahre = spanne(buchungen.map((e) => wirtschaftsjahrZu(e.date, einstellung).jahr));
  const kalenderjahre = spanne(buchungen.map((e) => kalenderjahr(e.date)));
  const jahre: GeschaeftsjahrZahlen[] = [];
  const hinweise: string[] = [];
  for (const jahr of geschaeftsjahre) {
    const { report } = await abschlussAusJournal(jahr, company.kontenrahmen, tx);
    jahre.push(jahreszahlen(jahr, report));
    hinweise.push(...abschlussHinweise(report, company.kontenrahmen, "hinweis").map((h) => `${jahr}: ${h.text}`));
  }
  const umsatzsteuer: UmsatzsteuerZahlen[] = [];
  const context = vatFiguresContext(tx);
  for (const jahr of kalenderjahre) {
    const quartale: VatFigures[] = [];
    for (const month of [41, 42, 43, 44]) quartale.push(await computeVatFigures({ year: jahr, month }, tx, context));
    umsatzsteuer.push(steuerzahlen(jahr, quartale));
  }
  hinweise.push(
    ...(await andereBuchungen(tx, quellen, geschaeftsjahre)),
    ...(await gewinnermittlung(tx, company, geschaeftsjahre[0]!)),
    ...(await zahlungenAufForderungen(tx, company.kontenrahmen, buchungen)),
    ...erloeseOhneSchluessel(company.kontenrahmen, buchungen),
  );
  return { jahre, umsatzsteuer, hinweise };
}

/** Alle Jahre von der ersten bis zur letzten Buchung; dazwischen trägt der Vortrag */
function spanne(jahre: readonly number[]): number[] {
  const erstes = jahre.reduce((a, b) => Math.min(a, b));
  const letztes = jahre.reduce((a, b) => Math.max(a, b));
  return Array.from({ length: letztes - erstes + 1 }, (_, i) => erstes + i);
}

const jahreszahlen = (jahr: number, { jahresergebnis, aktiva, passiva }: Abschluss): GeschaeftsjahrZahlen => ({
  jahr,
  ergebnis: jahresergebnis,
  aktiva,
  passiva,
});

function steuerzahlen(jahr: number, quartale: readonly VatFigures[]): UmsatzsteuerZahlen {
  const summe = (wert: (f: VatFigures) => Cents) => quartale.reduce((s, f) => s + wert(f), 0);
  return {
    jahr,
    umsatz19: summe((f) => f.kz81),
    umsatz7: summe((f) => f.kz86),
    umsatzsteuer: summe((f) => f.tax81 + f.tax86),
    kz46: summe((f) => f.kz46),
    kz47: summe((f) => f.kz47),
    kz84: summe((f) => f.kz84),
    kz85: summe((f) => f.kz85),
    vorsteuer: summe((f) => f.kz66 + f.kz67 + f.kz61 + f.kz62),
    zahllast: summe(kz83WieGebucht),
  };
}

/** Ein Jahr, in dem Haben schon selbst gebucht hat, enthielte denselben Vorgang vielleicht zweimal, etwa eine Bankbuchung */
async function andereBuchungen(tx: Tx, quellen: readonly string[], jahre: readonly number[]): Promise<string[]> {
  const e = schema.journalEntries;
  const x = schema.externalImports;
  const hinweise: string[] = [];
  for (const jahr of jahre) {
    const { from, to } = await ledgerRangeDerFirma(jahr, undefined, tx);
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(e)
      .leftJoin(x, eq(x.entryId, e.id))
      .where(and(gte(e.date, from), lt(e.date, to), ne(e.sourceType, "eroeffnung"), or(sql`${x.id} is null`, notInArray(x.source, [...quellen]))));
    const n = row?.n ?? 0;
    if (n > 0)
      hinweise.push(
        `${jahr}: Im Journal ${n === 1 ? "steht schon eine andere Buchung" : `stehen schon ${n} andere Buchungen`}. Ist derselbe Vorgang auch im Stapel, zählt er doppelt; die Zahlen oben enthalten beides.`,
      );
  }
  return hinweise;
}

const gewinnermittlung = async (tx: Tx, company: Company, erstesJahr: number): Promise<string[]> =>
  gewinnermittlungImJahr(company, erstesJahr) === "bilanz"
    ? ohneAnfangsbestand(tx, erstesJahr)
    : ["Das Ergebnis hier zählt nach dem Buchungsdatum. Die EÜR in Haben zählt nach der Zahlung und kann davon abweichen."];

/** Saldenvorträge lehnt der Import ab; begann die Firma vor dem ersten Jahr, fehlen ihre Anfangsbestände */
async function ohneAnfangsbestand(tx: Tx, erstesJahr: number): Promise<string[]> {
  const { from } = await ledgerRangeDerFirma(erstesJahr, undefined, tx);
  const e = schema.journalEntries;
  const [frueher] = await tx
    .select({ datum: min(e.date) })
    .from(e)
    .where(or(lt(e.date, from), and(eq(e.sourceType, "eroeffnung"), lte(e.date, from))));
  if (frueher?.datum) return [];
  return [
    `${erstesJahr}: Der Stapel beginnt ohne Anfangsbestände. Gab es die Firma schon vorher, fehlen sie in der Bilanz; das Ergebnis ist davon nicht berührt.`,
  ];
}

/** Bei Ist-Versteuerung kann hinter einer Zahlung auf ein Debitorenkonto ein Umsatz stehen, den der Stapel nicht enthält */
async function zahlungenAufForderungen(tx: Tx, kontenrahmen: Kontenrahmen, buchungen: readonly ExternalJournal[]): Promise<string[]> {
  const jahre = new Set(
    buchungen.filter((b) => b.lines.some((z) => z.credit > 0 && istForderungskonto(kontenrahmen, z.account))).map((b) => kalenderjahr(b.date)),
  );
  const hinweise: string[] = [];
  for (const jahr of [...jahre].sort())
    if ((await versteuerungForYear(jahr, tx)) === "ist")
      hinweise.push(
        `${jahr}: Der Stapel enthält Zahlungen auf Debitorenkonten. Gehören sie zu steuerpflichtigen Umsätzen aus der Zeit davor, fehlen diese in der Umsatzsteuer.`,
      );
  return hinweise;
}

/** Erlöskonten der Klasse 8 (SKR03) bzw. 4 (SKR04), ohne Zinsen und andere Erträge */
const ERLOESKLASSE = { SKR03: "8", SKR04: "4" } as const;

/** Steuerfreie und im Ausland steuerbare Umsätze tragen im Stapel keinen Schlüssel, aus dem Haben eine Kennzahl nimmt */
function erloeseOhneSchluessel(kontenrahmen: Kontenrahmen, buchungen: readonly ExternalJournal[]): string[] {
  const jahre = new Map<number, number>();
  for (const b of buchungen)
    if (b.lines.some((z) => z.taxCode === null && z.account.startsWith(ERLOESKLASSE[kontenrahmen]) && guvArt(kontenrahmen, z.account) === "ertrag"))
      jahre.set(kalenderjahr(b.date), (jahre.get(kalenderjahr(b.date)) ?? 0) + 1);
  return [...jahre].map(
    ([jahr, n]) =>
      `${jahr}: ${n === 1 ? "Eine Buchung auf einem Erlöskonto trägt" : `${n} Buchungen auf Erlöskonten tragen`} keine Umsatzsteuer. Steuerfreie Umsätze und solche mit Reverse Charge fehlen deshalb in der Voranmeldung von Haben.`,
  );
}
