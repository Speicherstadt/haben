import { abgabeNichtErsetzt } from "./abgabe-stand.ts";
import { kleinunternehmerAbzuege } from "./euer-ku.ts";
import { fehlendeMonate } from "./fehlende-voranmeldungen.ts";
import { vorauszahlungssoll, zuletztGesendet } from "./vorauszahlungen.ts";
import {
  ACCOUNTS,
  taxOf,
  toElsterSteuernummer,
  toWholeEuros,
  type Cents,
  type EuerResult,
  type Aufwandskategorie,
  type ExpenseCategory,
  type PauschaleArt,
  filingPeriodsOfYear,
  formatEuro,
  isEinzelunternehmen,
  isKapitalgesellschaft,
  isQuarter,
  monthsOfPeriod,
  MONTHS,
  periodKey,
  STEUER_KONTEN,
  type JournalKennzahl,
  type Kontenrahmen,
  type VatFrequencySetting,
} from "@haben/core";
import {
  buildEuerXml,
  buildUstErklaerungXml,
  ERSTES_ERKLAERUNGSJAHR,
  euerTotals,
  EUER_IAB_KORREKTUREN,
  euerUstUmgliedern,
  euerVorzeichenMeldungen,
  ustErklaerungLeer,
  ustErklaerungResult,
  type AveuerAnlage,
  type ElsterClient,
  type ElsterResult,
  type EuerFigureKey,
  type EuerFigures,
  type UstErklaerungFigures,
} from "@haben/elster";
import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { iabEuerWerte, jahrespauschaleBetrag, listAssets, tagespauschaleAusschluss } from "../buchhaltung/index.ts";
import { companyIssues, kleinunternehmerForYear, loadCompany, versteuerungForYear, type Company } from "../stammdaten/index.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import {
  euerForYear,
  lohnZahlungenUmJahreswechsel,
  umsatzsteuerVorjahreUmJahreswechsel,
  vorauszahlungVorjahrHinweis,
  ZEHN_TAGE_REGEL,
  zehnTageKennzeichen,
  type ZehnTageKennzeichen,
} from "../auswertungen/index.ts";
import { computeVatFigures, loadFrequencies, type VatFigures } from "../umsatzsteuer/index.ts";
import { kz48Einordnen, type Kz48Gesperrt } from "./kz48.ts";
import { PRODUKT_VERSION, uebermitteln } from "../elster/index.ts";

export { AnnualError } from "./fehler.ts";
import { AnnualError } from "./fehler.ts";
import { erklaerteZeilen } from "./zeilenwerte.ts";

export type AnnualForm = "ust" | "euer";
/** Im Verlauf stehen auch Körperschaft- und Gewerbesteuer und die bis #2739 aus Haben gesendeten oder vermerkten Einkommensteuererklärungen */
export type VerlaufForm = AnnualForm | "est" | "kst" | "gewst";

export interface Issue {
  /** fehler: nicht sendbar; hinweis: sendbar, aber prüfen */
  tone: "fehler" | "hinweis";
  text: string;
  link?: "/einstellungen" | "/anlagen" | "/umsatzsteuer" | "/bank" | "/pauschalen";
  /** Bereich der Einstellungen für den Link; am Handy zeigt /einstellungen ohne Bereich nur die Liste */
  bereich?: "firma" | "persoenlich";
  /** Zeitraum der Umsatzsteuer für den Link („2025-Q4“); ohne Angabe leitet /umsatzsteuer auf den laufenden Zeitraum um */
  zeitraum?: string;
}

export interface IssueOptions {
  /** Für das Jahr liegt ein Vermerk „außerhalb von Haben abgegeben“ vor; Meldungen aus Habens eigenen (leeren) Daten treten zurück (#869) */
  vermerkt?: boolean;
}

// ------------------------------------------------------------------ Umsatzsteuererklärung

export interface UstYear {
  figures: UstErklaerungFigures;
  steuer: Cents;
  abschluss: Cents;
  /**
   * Steuerfreie Umsätze ohne Vorsteuerabzug (Kz 48), die Haben keiner Zeile der Erklärung zuordnen kann: keine
   * lesbare Nummer in § 4 UStG oder die Hilfsumsatz-Frage der Nr. 8 a bis h, 9 a und 10 (Zeile 49). Solange
   * welche da sind, sperrt die Erklärung.
   */
  kz48Gesperrt: Kz48Gesperrt[];
  /** Monate ohne gesendete Voranmeldung (Monat oder Quartal), ohne die befreiten */
  missingMonths: number[];
  /** Letzter Voranmeldungszeitraum des Jahres nach der Einstellung: „2025-Q4“ bzw. „2025-12“, null ohne Voranmeldung */
  lastFilingPeriod: string | null;
}

/**
 * Letzter Voranmeldungszeitraum eines Jahres nach der Einstellung. Der Hinweis zu fehlenden Voranmeldungen verlinkt
 * damit einen Zeitraum des betroffenen Jahres statt des laufenden (#869).
 */
export function lastFilingPeriodKey(settings: readonly VatFrequencySetting[], year: number): string | null {
  const last = filingPeriodsOfYear(settings, year).at(-1);
  return last ? periodKey(last) : null;
}

/**
 * Kz 650 (E3106101) in Cent: die Summe der Kz 50 der Voranmeldungszeiträume des Jahres (#1809), je Zeitraum nie negativ.
 * Anders als die übrigen Kennzahlen lässt sich Kz 50 nicht über Monate summieren: Ein Wiedereingang hebt einen
 * Forderungsausfall nur im selben Zeitraum auf (vat-journal.ts), bei vierteljährlicher Abgabe also auch einen aus einem
 * anderen Monat des Quartals. Monate ohne Voranmeldung (befreit) zählen je Monat.
 */
async function kz50DerVoranmeldungen(year: number, months: readonly VatFigures[], frequencies: readonly VatFrequencySetting[]) {
  const quartale = filingPeriodsOfYear(frequencies, year).filter(isQuarter);
  const imQuartal = new Set(quartale.flatMap((q) => monthsOfPeriod(q).map((m) => m.month)));
  const monatlich = months.filter((_, i) => !imQuartal.has(i + 1)).map((m) => m.kz50);
  const vierteljaehrlich = (await Promise.all(quartale.map((q) => computeVatFigures(q)))).map((q) => q.kz50);
  return [...monatlich, ...vierteljaehrlich].reduce((s, kz50) => s + Math.max(0, kz50), 0);
}

/** Zahlen der Umsatzsteuererklärung: Summe der zwölf Monate aus den Buchungen, Vorauszahlungen aus den gesendeten Voranmeldungen */
export async function ustYear(year: number): Promise<UstYear> {
  const months = await Promise.all(Array.from({ length: 12 }, (_, i) => computeVatFigures({ year, month: i + 1 })));
  const total = (key: JournalKennzahl) => months.reduce((s, m) => s + m[key], 0);
  // Wie in der Voranmeldung: Bemessungsgrundlage in vollen Euro, Steuer daraus
  const base19 = toWholeEuros(total("kz81"));
  const base7 = toWholeEuros(total("kz86"));
  const base89 = toWholeEuros(total("kz89"));
  const base93 = toWholeEuros(total("kz93"));

  // Steuerfreie Umsätze ohne Vorsteuerabzug (Kz 48) aus den Befreiungsgründen aller Monatsquellen
  const kz48 = kz48Einordnen(months, year);

  // Je Monat zählt die zuletzt gesendete Anmeldung (bei Berichtigungen die berichtigte)
  const latest = await zuletztGesendet(year);
  // Ein gesendetes Quartal deckt seine drei Monate; befreite Monate fehlen nicht
  const covered = new Set([...latest.keys()].flatMap((month) => monthsOfPeriod({ year, month }).map((m) => m.month)));
  const frequencies = await loadFrequencies();

  const figures: UstErklaerungFigures = {
    base19,
    tax19: taxOf(base19, 1900),
    base7,
    tax7: taxOf(base7, 700),
    vorsteuer: total("kz66"),
    vorauszahlungen: await vorauszahlungssoll(year, latest),
    // Auch hier Bemessungsgrundlagen in vollen Euro; die Steuerbeträge bleiben centgenau
    kz21: toWholeEuros(total("kz21")),
    kz45: toWholeEuros(total("kz45")),
    kz60: toWholeEuros(total("kz60")),
    // Kz 650 (E3106101): die Kz 50 der Voranmeldungen aus denselben Journalzeilen, in Kz 81/86 schon enthalten
    kz50: toWholeEuros(await kz50DerVoranmeldungen(year, months, frequencies)),
    kz41: toWholeEuros(total("kz41")),
    kz43: toWholeEuros(total("kz43")),
    kz89: base89,
    // Erwerbsteuer wie Kz 81 aus der vollen Bemessungsgrundlage, nicht als Summe der Belegsteuern
    tax89: taxOf(base89, 1900),
    kz93: base93,
    tax93: taxOf(base93, 700),
    kz46: toWholeEuros(total("kz46")),
    kz47: total("kz47"),
    kz84: toWholeEuros(total("kz84")),
    kz85: total("kz85"),
    kz61: total("kz61"),
    kz62: total("kz62"),
    kz67: total("kz67"),
    // Auch hier je Zeile die Jahressumme in vollen Euro
    kz48Zeile46: toWholeEuros(kz48.zeile46),
    kz48Zeile47: toWholeEuros(kz48.zeile47),
    kz48Zeile47Nummern: kz48.nummern,
  };
  return {
    figures,
    ...ustErklaerungResult(figures),
    kz48Gesperrt: kz48.gesperrt,
    missingMonths: fehlendeMonate(frequencies, year, covered),
    lastFilingPeriod: lastFilingPeriodKey(frequencies, year),
  };
}

/** `kleinunternehmer`: Status im Jahr der Erklärung (kleinunternehmerForYear), nicht der heutige */
export function ustIssues(kleinunternehmer: boolean, data: UstYear, year: number, { vermerkt = false }: IssueOptions = {}): Issue[] {
  const issues: Issue[] = [];
  if (kleinunternehmer) {
    issues.push({
      tone: "fehler",
      text:
        year >= 2024
          ? "Als Kleinunternehmer gibst du ab 2024 keine Umsatzsteuererklärung mehr ab, außer das Finanzamt fordert dazu auf."
          : `Für ${year} gibst du auch als Kleinunternehmer noch eine Umsatzsteuererklärung ab (erst ab 2024 nicht mehr). Die Angaben für Kleinunternehmer kann Haben nicht übermitteln; gib sie im ELSTER-Portal ab.`,
    });
  }
  // Steuerfreie Umsätze ohne Vorsteuerabzug, die Haben keiner Zeile zuordnen kann, sperren die Übermittlung
  const eintrag = (e: Kz48Gesperrt) => (e.text ? `${e.quelle} („${e.text}“)` : e.quelle);
  const ohneNummer = data.kz48Gesperrt.filter((e) => e.grund === "nummer");
  if (ohneNummer.length > 0) {
    issues.push({
      tone: "fehler",
      text: `Steuerfreie Umsätze ohne Vorsteuerabzug ohne lesbare Nummer in § 4 UStG: ${ohneNummer.map(eintrag).join(", ")}. Gib bei künftigen Rechnungen den Befreiungsgrund mit der Nummer an, z. B. „Steuerfrei nach § 4 Nr. 21 UStG“; dieses Jahr gibst du im ELSTER-Portal ab.`,
    });
  }
  const hilfsumsaetze = data.kz48Gesperrt.filter((e) => e.grund === "hilfsumsatz");
  if (hilfsumsaetze.length > 0) {
    issues.push({
      tone: "fehler",
      text: `Steuerfreie Umsätze nach § 4 Nr. 8 a bis h, 9 a oder 10 UStG (${hilfsumsaetze.map(eintrag).join(", ")}): Ob sie zum Gesamtumsatz gehören (Hilfsumsatz, UStAE 19.3 Abs. 2), kann Haben nicht entscheiden; dieses Jahr gibst du im ELSTER-Portal ab.`,
    });
  }
  // Mit Vermerk hat das Finanzamt die Erklärung längst; Habens leere Daten sagen dazu nichts mehr
  if (!vermerkt && ustErklaerungLeer(data.figures) && data.kz48Gesperrt.length === 0) {
    issues.push({ tone: "fehler", text: "Keine Umsätze und keine Vorsteuer: eine Nullerklärung geht über das ELSTER-Portal." });
  }
  if (data.missingMonths.length > 0 && !kleinunternehmer && !vermerkt) {
    issues.push({
      tone: "hinweis",
      text: `${data.missingMonths.length === 12 ? "Für keinen Monat gibt es" : `Für ${data.missingMonths.length} Monat${data.missingMonths.length === 1 ? "" : "e"} fehlt`} eine in Haben gesendete Voranmeldung. Als Vorauszahlungssoll zählen nur diese; Voranmeldungen aus einem anderen Programm fehlen darin.`,
      link: "/umsatzsteuer",
      ...(data.lastFilingPeriod ? { zeitraum: data.lastFilingPeriod } : {}),
    });
  }
  return issues;
}

// ------------------------------------------------------------------ Anlage EÜR

/**
 * Kategorie der Belege → Zeile der Anlage EÜR; Anlagen über die AfA, die Einfuhrumsatzsteuer als gezahlte Vorsteuer. Nicht
 * abziehbare Geschenke kommen nie als Zeile „ausgabe:…“ an: Die EÜR führt sie nur nachrichtlich (Zeile 62, Kz 164, #2474).
 */
const EUER_CATEGORY_FIELDS: Record<Exclude<Aufwandskategorie, "geschenkeNichtAbziehbar">, EuerFigureKey> = {
  software: "edv",
  edv: "edv",
  // Anlage EÜR 2025: Erhaltungsaufwendungen (Zeile 48, Kz 225) und Miete/Pacht für Geschäftsräume (Zeile 39, Kz 150)
  reparatur: "erhaltung",
  miete: "miete",
  // § 4 Abs. 5 Satz 1 Nr. 6b EStG: die Aufwendungen für das häusliche Arbeitszimmer, Zeile 65 der Anlage EÜR 2025 (E6003101)
  arbeitszimmer: "arbeitszimmer",
  // Anlage EÜR 2025, Zeile 47 (Kz 222) „Miete/Leasing für bewegliche Wirtschaftsgüter (ohne Kfz)“ (#2363)
  geraeteMiete: "mieteLeasing",
  geraeteLeasing: "mieteLeasing",
  hardware: "gwg",
  telefon: "telekommunikation",
  internet: "telekommunikation",
  buero: "arbeitsmittel",
  literatur: "arbeitsmittel",
  porto: "arbeitsmittel",
  // Anlage EÜR 2025, Zeile 60 „Übrige unbeschränkt abziehbare Betriebsausgaben“
  betriebsbedarf: "uebrige",
  fortbildung: "fortbildung",
  fahrtkosten: "kfzSonstige",
  uebernachtung: "reisekosten",
  werbung: "werbung",
  bewirtung: "bewirtung",
  geschenke: "geschenke",
  beratung: "beratung",
  buchfuehrung: "beratung",
  wareneinkauf: "waren",
  fremdleistung: "fremdleistungen",
  geldverkehr: "uebrige",
  kfzBetrieb: "kfzSonstige",
  kfzVersicherung: "kfzSteuerVersicherung",
  kfzSteuer: "kfzSteuerVersicherung",
  kfzReparatur: "kfzSonstige",
  kfzLeasing: "kfzLeasing",
  // Zeile 70 „Sonstige tatsächliche Fahrtkosten ohne AfA und Zinsen“; eine Zeile „sonstige Kfz-Kosten“ gibt es nicht
  kfzSonstige: "kfzSonstige",
  versicherung: "beitraegeVersicherungen",
  beitraege: "beitraegeVersicherungen",
  // Zeile 30: Gehälter, Löhne und Versicherungsbeiträge für Arbeitnehmer (Anleitung zur Anlage EÜR 2025)
  berufsgenossenschaft: "personal",
  versorgungskassen: "personal",
  sonstiges: "uebrige",
};

/**
 * Pauschalen ohne Beleg: Homeoffice als Tagespauschale, Fahrten als Nutzungseinlage, Verpflegung als beschränkt abziehbar,
 * die Wege zur Betriebsstätte in der eigenen Zeile der Entfernungspauschale (Zeile 73 der Anlage EÜR 2025)
 */
const PAUSCHALE_FIELDS: Record<PauschaleArt, EuerFigureKey> = {
  homeoffice: "tagespauschale",
  fahrt: "fahrtNutzungseinlage",
  verpflegung: "verpflegung",
  entfernung: "entfernungspauschale",
  // § 4 Abs. 5 Satz 1 Nr. 6b EStG: dieselbe Zeile wie der Beleganteil (E6003101), nicht die Tagespauschale
  arbeitszimmer: "arbeitszimmer",
};

/** Verteilt die EÜR von Haben auf die Zeilen der Anlage EÜR. Summen und Gewinn bleiben gleich. */
function euerFigures(euer: EuerResult): EuerFigures {
  const figures: EuerFigures = {};
  const add = (key: EuerFigureKey, cents: Cents) => {
    if (cents !== 0) figures[key] = (figures[key] ?? 0) + cents;
  };
  for (const line of [...euer.einnahmen, ...euer.ausgaben]) {
    if (line.key.startsWith("ausgabe:")) {
      const category = line.key.slice("ausgabe:".length) as ExpenseCategory;
      add(category in EUER_CATEGORY_FIELDS ? EUER_CATEGORY_FIELDS[category as keyof typeof EUER_CATEGORY_FIELDS] : "uebrige", line.amount);
      continue;
    }
    if (line.key.startsWith("pauschale:")) {
      add(PAUSCHALE_FIELDS[line.key.slice("pauschale:".length) as PauschaleArt], line.amount);
      continue;
    }
    const key = (
      {
        einnahmenKleinunternehmer: "kleinunternehmer",
        einnahmenSteuerpflichtig: "steuerpflichtig",
        einnahmenSteuerfrei: "steuerfrei",
        // Zeile 19 „Veräußerung oder Entnahme von Anlagevermögen“ (E6000801), Entnahme einer Anlage (#1970)
        anlagenabgang: "anlagenabgang",
        privateKfz: "privateKfz",
        sachentnahmen: "sachentnahmen",
        vereinnahmteUst: "vereinnahmteUst",
        ustEntnahmen: "vereinnahmteUst",
        erstatteteUst: "erstatteteUst",
        afa: "afaBeweglich",
        sonderAfa: "sonderAfa",
        gwg: "gwg",
        sammelposten: "sammelposten",
        restbuchwert: "restbuchwert",
        personal: "personal",
        // Zinsen und Zuschläge zu betrieblichen Steuern: übrige unbeschränkt abziehbare Betriebsausgaben, nicht die
        // Schuldzinsen der Zeilen 55 und 56 (die rechnen für § 4 Abs. 4a EStG mit Darlehenszinsen)
        steuerNebenleistungen: "uebrige",
        schuldzinsenAnlage: "schuldzinsenAnlage",
        schuldzinsen: "schuldzinsen",
        vorsteuer: "vorsteuer",
        gezahlteUst: "gezahlteUst",
        // Kursgewinne sind nicht steuerbare Einnahmen, Kursverluste übrige Ausgaben
        kursgewinne: "steuerfrei",
        kursverluste: "uebrige",
      } as const
    )[line.key as Exclude<EuerResult["einnahmen"][number]["key"], `ausgabe:${string}` | `pauschale:${string}`>];
    add(key, line.amount);
  }
  if (euer.bewirtungNichtAbziehbar !== 0) figures.bewirtungNichtAbziehbar = euer.bewirtungNichtAbziehbar;
  if (euer.geschenkeNichtAbziehbar !== 0) figures.geschenkeNichtAbziehbar = euer.geschenkeNichtAbziehbar;
  if (euer.gewerbesteuerNichtAbziehbar !== 0) figures.gewerbesteuerNichtAbziehbar = euer.gewerbesteuerNichtAbziehbar;
  return figures;
}

/** Entnahmen und Einlagen laut Journal (Privatkonten), je Buchung in deren Kontenrahmen, damit ein Wechsel das Vorjahr nicht verfälscht */
async function privateMovements(year: number) {
  const rows = await db
    .select({
      kontenrahmen: schema.journalEntries.kontenrahmen,
      account: schema.journalLines.account,
      saldo: sql<string>`coalesce(sum(${schema.journalLines.debit} - ${schema.journalLines.credit}), 0)`,
    })
    .from(schema.journalLines)
    .innerJoin(schema.journalEntries, eq(schema.journalEntries.id, schema.journalLines.entryId))
    .where(
      and(
        gte(schema.journalEntries.date, `${year}-01-01`),
        lt(schema.journalEntries.date, `${year + 1}-01-01`),
        or(
          ...(["SKR03", "SKR04"] as const).map((kr) =>
            and(
              eq(schema.journalEntries.kontenrahmen, kr),
              inArray(schema.journalLines.account, [
                ACCOUNTS[kr].privatentnahmen,
                ACCOUNTS[kr].spenden,
                STEUER_KONTEN[kr].privatsteuern,
                ACCOUNTS[kr].privateinlagen,
              ]),
            ),
          ),
        ),
      ),
    )
    .groupBy(schema.journalEntries.kontenrahmen, schema.journalLines.account);
  const saldo = (konto: (kr: Kontenrahmen) => string) => rows.filter((r) => r.account === konto(r.kontenrahmen)).reduce((sum, r) => sum + Number(r.saldo), 0);
  // Private Steuern vom Geschäftskonto (Privatsteuern, steuerzahlung.ts) sind Entnahmen, ihre Erstattungen mindern sie.
  // Übersteigen die Erstattungen die Zahlungen, ist der Rest eine Einlage: Die Anlage EÜR kennt keine negativen Entnahmen.
  const privatsteuern = saldo((kr) => STEUER_KONTEN[kr].privatsteuern);
  return {
    // Private Spenden (Zuwendungen, Spenden) sind Entnahmen wie jede andere
    entnahmen: saldo((kr) => ACCOUNTS[kr].privatentnahmen) + saldo((kr) => ACCOUNTS[kr].spenden) + Math.max(0, privatsteuern),
    einlagen: -saldo((kr) => ACCOUNTS[kr].privateinlagen) + Math.max(0, -privatsteuern) || 0,
  };
}

export interface EuerYear {
  /** Jahr der Erklärung; die Zeilen der Anlage EÜR in den Meldungen richten sich danach (euerUstZeilen) */
  year: number;
  figures: EuerFigures;
  einnahmen: Cents;
  ausgaben: Cents;
  gewinn: Cents;
  anlagen: AveuerAnlage[];
  /** Anlagen, deren AfA bzw. Privatnutzung für das Jahr noch nicht gebucht ist */
  pendingAssets: number;
  offeneIabPruefungen: number;
  offeneIabReste: number;
  /** Lohnzahlungen um den Jahreswechsel (§ 11 Abs. 2 Satz 2 EStG), siehe lohnZahlungenUmJahreswechsel */
  lohnUmJahreswechsel: number;
  /** Umsatzsteuer früherer Jahre um den Jahreswechsel, siehe umsatzsteuerVorjahreUmJahreswechsel */
  ustUmJahreswechsel: number;
  /** Vorauszahlungen für das Vorjahr, die hier zählen, weil es gesperrt war (vorauszahlungVorjahrHinweis) */
  vorauszahlungHinweis: string | null;
  /** Welche Vorauszahlungen um den Jahreswechsel diese EÜR verschiebt; wird mit der Übermittlung gespeichert (ZEHN_TAGE_REGEL) */
  zehnTage: ZehnTageKennzeichen;
  /** Umsatzsteuer, die zwischen Zeile 18 und Zeile 58 umgegliedert wurde (#933); leer, wenn nichts umzugliedern war */
  ustUmgliederung: string[];
  /**
   * Tagespauschale, die im Jahr mit dem Arbeitszimmer zusammenfällt (Nr. 6c Satz 3, „soweit“), mit den Monaten, die
   * den Ausschluss tragen. Steht getrennt von `figures`, weil die Anzeige beide Beträge zeigen muss und nur Summe und
   * Übermittlung gekürzt werden.
   */
  tagespauschaleAusschluss: { betrag: Cents; monate: number[] };
  /** Betrag der gebuchten Jahrespauschale des Jahres; `figures.arbeitszimmer` enthält sie zusammen mit den Belegen */
  jahrespauschale: Cents;
}

export async function euerYear(year: number): Promise<EuerYear> {
  const [euer, movements, assets, lohnUmJahreswechsel, ustUmJahreswechsel, vorauszahlungHinweis, zehnTage, iab, ausschluss] = await Promise.all([
    euerForYear(year),
    privateMovements(year),
    listAssets(year),
    lohnZahlungenUmJahreswechsel(year),
    umsatzsteuerVorjahreUmJahreswechsel(year),
    vorauszahlungVorjahrHinweis(year),
    zehnTageKennzeichen(year),
    iabEuerWerte(year),
    tagespauschaleAusschluss(year),
  ]);
  // figures.arbeitszimmer trägt die Belege UND die Pauschale; der Betrag der Pauschale trennt beide für den Hinweis
  const pauschaleArbeitszimmer = await jahrespauschaleBetrag(year);
  // Ein negativer Saldo zwischen Zeile 58 und Zeile 18 wird umgegliedert, damit Anzeige und Übermittlung gleich sind (#933)
  const roheFiguren: EuerFigures = { ...euerFigures(euer), ...movements, ...iab.figures };
  const kuAbzuege = await kleinunternehmerAbzuege(year);
  if (kuAbzuege !== undefined) roheFiguren.kleinunternehmerAbzuege = kuAbzuege;
  const { figures, umgliederungen: ustUmgliederung } = euerUstUmgliedern(roheFiguren, year);
  const anlagen: AveuerAnlage[] = assets
    .filter((a) => a.year && a.method !== "gwg")
    .map((a) => ({
      gruppe: a.method === "sammelposten" ? "sammelposten" : a.kind === "kfz" ? "kfz" : a.kind === "buero" ? "buero" : "andere",
      bezeichnung: a.name,
      anschaffung: a.acquisitionDate,
      // ELSTER-Hilfe zur AVEÜR: Anschaffungskosten und Zugänge nach Herabsetzung gemäß § 7g Abs. 2 EStG.
      anschaffungskosten: a.steuerlicheAnschaffungskosten,
      // Zugänge des Jahres stehen wie bei EasyCash&Tax im Buchwert zu Beginn
      buchwertBeginn: a.year!.opening + a.year!.addition,
      afa: a.year!.depreciation,
      sonderAfa: a.year!.specialDepreciation,
      abgang: a.year!.disposal,
      buchwertEnde: a.year!.closing,
      // Antrieb ist bei erfasster Privatnutzung und bei der AfA nach § 7 Abs. 2a EStG bekannt; sonst gilt das Kfz als Verbrenner
      ...(a.kind === "kfz" ? { elektro: a.method === "elektro" || (a.privateUse ? a.privateUse.drive !== "verbrenner" : false) } : {}),
    }));

  const pendingAssets = assets.filter((a) => a.pending).length;
  return {
    year,
    figures,
    ...euerTotals(figures, ausschluss.betrag),
    tagespauschaleAusschluss: ausschluss,
    jahrespauschale: pauschaleArbeitszimmer,
    anlagen,
    pendingAssets,
    offeneIabPruefungen: iab.offeneIabPruefungen,
    offeneIabReste: iab.offeneIabReste,
    lohnUmJahreswechsel,
    ustUmJahreswechsel,
    vorauszahlungHinweis,
    zehnTage,
    ustUmgliederung,
  };
}

export function euerIssues(company: Company, data: EuerYear, { vermerkt = false }: IssueOptions = {}): Issue[] {
  const issues: Issue[] = [];
  // Zeile 18 und 58 der Anlage EÜR nehmen kein Vorzeichen an: ein negativer Saldo wird umgegliedert (#933, Vorgabe aus #708)
  for (const text of data.ustUmgliederung) issues.push({ tone: "hinweis", text, link: "/bank" });
  // Rückfall: bliebe danach ein negativer Betrag übrig, lehnt ERiC beim Senden ab (#708)
  for (const text of euerVorzeichenMeldungen(data.figures, data.year)) issues.push({ tone: "fehler", text, link: "/bank" });
  if (!company.einkunftsart || !company.taetigkeit.trim()) {
    issues.push({ tone: "fehler", text: "Für die Anlage EÜR fehlen Einkunftsart und Art des Betriebs.", link: "/einstellungen", bereich: "firma" });
  }
  if (data.pendingAssets > 0) {
    issues.push({
      tone: "fehler",
      text: `Für ${data.pendingAssets === 1 ? "eine Anlage" : `${data.pendingAssets} Anlagen`} ist die AfA bzw. Privatnutzung des Jahres noch nicht gebucht; Entnahmen und Anlagenverzeichnis wären unvollständig.`,
      link: "/anlagen",
    });
  }
  // Siehe ustIssues: der Vermerk „außerhalb von Haben abgegeben“ ersetzt die Meldung über Habens leere Daten
  if (data.offeneIabReste > 0)
    issues.push({ tone: "fehler", text: "Offene Investitionsabzugsbeträge mit abgelaufener Frist sind im Abzugsjahr zu korrigieren.", link: "/anlagen" });
  if (data.offeneIabPruefungen > 0) issues.push({ tone: "fehler", text: "Beim Investitionsabzugsbetrag fehlen Angaben zur Prüfung.", link: "/anlagen" });
  if (!vermerkt && data.einnahmen === 0 && data.ausgaben === 0 && !EUER_IAB_KORREKTUREN.some((feld) => data.figures[feld]))
    issues.push({ tone: "fehler", text: "Keine Betriebseinnahmen und -ausgaben im Jahr." });
  if (data.lohnUmJahreswechsel > 0) {
    issues.push({
      tone: "hinweis",
      text: `${data.lohnUmJahreswechsel === 1 ? "Eine Lohnzahlung liegt" : `${data.lohnUmJahreswechsel} Lohnzahlungen liegen`} zwischen 22. Dezember und 10. Januar. Regelmäßig wiederkehrende Ausgaben gehören dann in das Jahr, zu dem sie wirtschaftlich gehören (§ 11 Abs. 2 Satz 2 EStG), etwa die Lohnsteuer für Dezember. Haben zählt sie am Tag der Zahlung; prüfe die Zuordnung mit der Steuerberatung.`,
      link: "/bank",
    });
  }
  if (data.ustUmJahreswechsel > 0) {
    issues.push({
      tone: "hinweis",
      text: `${data.ustUmJahreswechsel === 1 ? "Eine Zahlung" : `${data.ustUmJahreswechsel} Zahlungen`} „Umsatzsteuer früherer Jahre“ zwischen 22. Dezember und 10. Januar. Eine Abschlusszahlung zählt im Jahr der Zahlung. Ist es die Vorauszahlung für Dezember bzw. das vierte Quartal, ordne sie der Voranmeldung zu: Ohne Dauerfristverlängerung ist sie am 10. Januar fällig, und Haben zählt sie dann im Vorjahr (§ 11 Abs. 2 Satz 2 EStG).`,
      link: "/bank",
    });
  }
  if (data.vorauszahlungHinweis) issues.push({ tone: "hinweis", text: data.vorauszahlungHinweis, link: "/bank" });
  // Beide Beträge dürfen gebucht sein; in die Erklärung geht nur einer (§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3 EStG).
  // Ohne diesen Satz wundert man sich über die Differenz zur gebuchten Tagespauschale.
  const tagespauschale = data.figures.tagespauschale ?? 0;
  const arbeitszimmer = data.figures.arbeitszimmer ?? 0;
  if (tagespauschale > 0 && arbeitszimmer > 0) {
    // Nr. 6c Satz 3 sagt „soweit“: Der Ausschluss trifft nur die Monate mit Mittelpunkt. Der Betrag kommt aus den
    // gebuchten Pauschalen, nicht aus dem Verhältnis von Monaten zu zwölft, damit die Zahl zum Beleg passt.
    const { betrag: ausschluss, monate } = data.tagespauschaleAusschluss;
    const bleibt = tagespauschale - ausschluss;
    if (ausschluss === 0 && data.jahrespauschale > 0) {
      // Beide Pauschalen liegen im Jahr, aber in verschiedenen Monaten: Dann bleibt jede voll stehen, und der
      // Satz „soweit“ greift nicht. Ein „0,00 Euro gehen nicht ein“ wäre hier irreführend.
      issues.push({
        tone: "hinweis",
        text: `Für das Arbeitszimmer sind ${formatEuro(arbeitszimmer)} und für die Tagespauschale ${formatEuro(tagespauschale)} gebucht, aber in verschiedenen Monaten. Der Abzug der Tagespauschale ist nur unzulässig, soweit sich die Zeiträume decken (§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3 EStG); hier bleibt deshalb jede der beiden Pauschalen in der Summe stehen.`,
        link: "/pauschalen",
      });
    } else if (ausschluss === 0) {
      // Der Betrag auf dem Arbeitszimmer kommt aus Belegen, nicht aus der Pauschale. Nr. 6b greift trotzdem, aber
      // ein Beleg trägt keinen Zeitraum: Welche Monate sich decken, weiß Haben hier nicht, und es verspricht
      // deshalb nichts, was es nicht rechnen kann.
      issues.push({
        tone: "hinweis",
        text: `Auf dem Arbeitszimmer liegen ${formatEuro(arbeitszimmer)} aus Belegen, dazu ${formatEuro(tagespauschale)} Tagespauschale; eine Jahrespauschale ist nicht gebucht. Der Abzug der Tagespauschale ist nicht zulässig, soweit ein Abzug nach Nr. 6b vorgenommen wird (§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3 EStG). Welchen Zeitraum die Belege betreffen, lässt sich aus ihnen nicht ablesen; Haben nimmt deshalb nichts aus der Summe und lässt beides stehen. Prüfe, ob sich die Zeiträume decken.`,
        link: "/pauschalen",
      });
    } else {
      issues.push({
        tone: "hinweis",
        text: `Für das Arbeitszimmer sind ${formatEuro(arbeitszimmer)} und für die Tagespauschale ${formatEuro(tagespauschale)} gebucht. Beides zusammen geht nicht: Der Abzug der Tagespauschale ist nicht zulässig, soweit ein Abzug für das Arbeitszimmer vorgenommen wird (§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3 EStG). Betroffen sind ${monate.map(monatsName).join(", ")}. In die Anlage EÜR gehen deshalb ${formatEuro(ausschluss)} der Tagespauschale nicht ein${bleibt > 0 ? `, ${formatEuro(bleibt)} bleiben` : ", die Tagespauschale fällt ganz aus der Summe"}.`,
        link: "/pauschalen",
      });
    }
  }
  // Nr. 6b Satz 3 stellt die Pauschale „anstelle der Aufwendungen“: Wer seinen Kostenanteil auf der Kategorie bucht
  // UND die Pauschale, zählt beides als Betriebsausgabe. Die Anleitung zur Anlage EÜR will die tatsächlichen
  // Aufwendungen dann als nicht abziehbar; diesen Ausweis führt Haben für das Arbeitszimmer nicht, deshalb sperrt es
  // die Übermittlung, bis eine der beiden Buchungen aufgehoben ist. Die Zeilennummer hängt am Jahr: Der Vordruck 2023
  // führt E6003101 unter Zeile 63 (Zeile 65 war dort der Leasing-Anteil), die Anleitung 2025 unter Zeile 65.
  // Auch eine Erstattung (negativer Beleganteil) sperrt: Sie minderte sonst still die Pauschale in E6003101.
  const beleganteil = arbeitszimmer - data.jahrespauschale;
  if (data.jahrespauschale > 0 && beleganteil !== 0) {
    issues.push({
      tone: "fehler",
      text: `Auf dem Arbeitszimmer ${beleganteil > 0 ? `liegen ${formatEuro(beleganteil)}` : `liegt eine Erstattung von ${formatEuro(-beleganteil)}`} aus Belegen und zusätzlich die Jahrespauschale von ${formatEuro(data.jahrespauschale)}. Die Pauschale gibt es nur anstelle der tatsächlichen Aufwendungen (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG); die Anleitung zur Anlage EÜR ${data.year} (Zeile ${data.year <= 2023 ? 63 : 65}) führt die Aufwendungen dann als nicht abziehbar, das kann Haben für das Arbeitszimmer noch nicht. Hebe eine der beiden Buchungen auf: die Jahrespauschale unter Pauschalen oder die Belege mit der Kategorie Arbeitszimmer.`,
      link: "/pauschalen",
    });
  }

  return issues;
}

const monatsName = (monat: number): string => MONTHS[monat - 1] ?? String(monat);

// ------------------------------------------------------------------ Für die Einkommensteuer

/**
 * Was die Einkommensteuer aus den Büchern braucht: Einkunftsart, Tätigkeit und Gewinn für Anlage S bzw. G (#2739).
 * Die Erklärung selbst gibt man in Mein ELSTER ab; die Erweiterung trägt genau diese Werte ein (mein-elster.ts).
 */
export interface EstGewinn {
  einkunftsart: "gewerbe" | "selbstaendig" | null;
  taetigkeit: string;
  /** Gewinn laut EÜR */
  gewinn: Cents;
  issues: Issue[];
}

/** Was fehlt, damit der Gewinn stimmt und Haben weiß, in welche Anlage er gehört */
export function estGewinnIssues(company: Company, euer: EuerYear, year: number, today: string): Issue[] {
  const issues: Issue[] = yearIssues(year, today);
  if (!company.einkunftsart) {
    issues.push({
      tone: "fehler",
      text: "Einkunftsart fehlt; ohne sie weiß Haben nicht, ob der Gewinn in Anlage G oder S gehört.",
      link: "/einstellungen",
      bereich: "firma",
    });
  }
  // Mein ELSTER schreibt Anlagen je Person mit Namen in die Überschrift; daran erkennt die Erweiterung die Anlage
  const a = company.taxpayer.a;
  if (!a?.vorname.trim() || !a.name.trim()) {
    issues.push({
      tone: "fehler",
      text: "Vor- und Nachname fehlen; die Erweiterung erkennt die Anlage in Mein ELSTER am Namen.",
      link: "/einstellungen",
      bereich: "persoenlich",
    });
  }
  if (euer.offeneIabReste > 0)
    issues.push({ tone: "fehler", text: "Offene Investitionsabzugsbeträge mit abgelaufener Frist sind im Abzugsjahr zu korrigieren.", link: "/anlagen" });
  if (euer.offeneIabPruefungen > 0) issues.push({ tone: "fehler", text: "Beim Investitionsabzugsbetrag fehlen Angaben zur Prüfung.", link: "/anlagen" });
  if (euer.pendingAssets > 0) {
    issues.push({ tone: "fehler", text: "AfA bzw. Privatnutzung des Jahres ist noch nicht gebucht; der Gewinn wäre falsch.", link: "/anlagen" });
  }
  return issues;
}

// ------------------------------------------------------------------ Übersicht und Übermittlung

function yearIssues(year: number, today: string): Issue[] {
  if (year < ERSTES_ERKLAERUNGSJAHR) return [{ tone: "fehler", text: `Jahreserklärungen sendet Haben ab ${ERSTES_ERKLAERUNGSJAHR}.` }];
  if (year >= Number(today.slice(0, 4))) return [{ tone: "fehler", text: "Die Erklärung lässt sich erst nach Ablauf des Jahres übermitteln." }];
  return [];
}

export async function submissions(year: number) {
  return (
    db
      .select({
        id: schema.annualSubmissions.id,
        form: schema.annualSubmissions.form,
        kind: schema.annualSubmissions.kind,
        ok: schema.annualSubmissions.ok,
        code: schema.annualSubmissions.code,
        message: schema.annualSubmissions.message,
        transferTicket: schema.annualSubmissions.transferTicket,
        correctsId: schema.annualSubmissions.correctsId,
        filedOn: schema.annualSubmissions.filedOn,
        note: schema.annualSubmissions.note,
        amount: sql<number | null>`(${schema.annualSubmissions.figures}->>'amount')::bigint`.mapWith(Number),
        hasPdf: sql<boolean>`${schema.annualSubmissions.protocolPdf} is not null`,
        createdAt: schema.annualSubmissions.createdAt,
      })
      .from(schema.annualSubmissions)
      // Die E-Bilanz steht auf der Abschluss-Seite (ebilanz.ts)
      .where(and(eq(schema.annualSubmissions.year, year), inArray(schema.annualSubmissions.form, ["ust", "euer", "est", "kst", "gewst"])))
      .orderBy(desc(schema.annualSubmissions.createdAt))
      .then((rows) => rows as (Omit<(typeof rows)[number], "form"> & { form: VerlaufForm })[])
  );
}

/**
 * Weicht die erklärte Schlusszeile vom Betrag des Vermerks ab, sagt die Seite das als Hinweis (#997). Gesperrt
 * wird nichts: Was beim Finanzamt liegt, steht im Übermittlungsprotokoll.
 */
function abweichungHinweis(form: "ust" | "euer", zeilen: Record<string, number>, vermerk: { amount: number | null } | null): Issue[] {
  const erklaert = zeilen[form === "ust" ? "abschluss" : "gewinn"];
  if (erklaert === undefined || !vermerk || vermerk.amount === null || erklaert === vermerk.amount) return [];
  const zeile = form === "ust" ? "Abschlusszahlung" : "Gewinn";
  return [
    {
      tone: "hinweis",
      text: `Im Übermittlungsprotokoll steht eine ${zeile} von ${formatEuro(erklaert)}, der Vermerk nennt ${formatEuro(vermerk.amount)}.`,
    },
  ];
}

function iabBerichtigungNoetig(vorher: Record<string, unknown>, aktuell: EuerFigures): boolean {
  return [...EUER_IAB_KORREKTUREN, "iabHerabsetzung" as const].some((feld) => (vorher[feld] ?? 0) !== (aktuell[feld] ?? 0));
}

async function gesendeteEuerWerte(id: string) {
  const [abgabe] = await db.select({ figures: schema.annualSubmissions.figures }).from(schema.annualSubmissions).where(eq(schema.annualSubmissions.id, id));
  return abgabe?.figures ?? {};
}

export async function annualOverview(year: number, today: string) {
  const company = await loadCompany();
  const [ust, euer, history] = await Promise.all([ustYear(year), euerYear(year), submissions(year)]);
  const base = [
    ...yearIssues(year, today),
    ...companyIssues(company).map((text): Issue => ({ tone: "fehler", text: `Firmendaten: ${text}`, link: "/einstellungen", bereich: "firma" })),
  ];
  const ersetzt = new Set(history.filter((h) => h.kind === "send" && h.ok).map((h) => h.correctsId));
  const sent = (form: AnnualForm) => history.find((h) => h.form === form && h.kind === "send" && h.ok && !ersetzt.has(h.id)) ?? null;
  // Eine außerhalb von Haben abgegebene Erklärung zählt als erledigt und trägt ihren Betrag (Umsatzsteuer: Abschlusszahlung, EÜR: Gewinn)
  const euerAbgabe = sent("euer");
  const iabBerichtigung = euerAbgabe ? iabBerichtigungNoetig(await gesendeteEuerWerte(euerAbgabe.id), euer.figures) : false;
  const submitted = (form: AnnualForm) => {
    const vermerk = history.find((h) => h.form === form && h.kind === "vermerk" && h.ok);
    if (!vermerk) return null;
    return {
      id: vermerk.id,
      filedOn: vermerk.filedOn,
      transferTicket: vermerk.transferTicket,
      note: vermerk.note,
      amount: vermerk.amount,
      hasPdf: vermerk.hasPdf,
    };
  };
  // Ein Vermerk „außerhalb von Haben abgegeben“ nimmt den Meldungen zu Habens leerem Jahr den Grund (#869)
  const ustVermerk = submitted("ust");
  const euerVermerk = submitted("euer");
  const [ustZeilen, euerZeilen] = await Promise.all([erklaerteZeilen(ustVermerk?.id ?? null), erklaerteZeilen(euerVermerk?.id ?? null)]);
  const kleinunternehmer = await kleinunternehmerForYear(year);
  /*
   * Die Summenzeilen der Seite zeigen nach einem Vermerk die erklärte Zahl (#1076): Habens eigene Rechnung kennt die
   * Veranlagung nicht, und in einem Jahr ohne Buchungen kehrt sie sogar das Vorzeichen um (0,00 - erklärtes Soll).
   * Die gerechneten Werte bleiben daneben stehen, weil vermerkPruefung und der Abweichungshinweis sie brauchen.
   */
  const ustAnzeige = {
    vorauszahlungen: ustZeilen.vorauszahlungen ?? ust.figures.vorauszahlungen,
    abschluss: ustZeilen.abschluss ?? ust.abschluss,
    ausVermerk: { vorauszahlungen: ustZeilen.vorauszahlungen !== undefined, abschluss: ustZeilen.abschluss !== undefined },
  };
  return {
    year,
    ust: {
      ...ust,
      issues: [...base, ...ustIssues(kleinunternehmer, ust, year, { vermerkt: ustVermerk !== null }), ...abweichungHinweis("ust", ustZeilen, ustVermerk)],
      // Kleinunternehmer geben ab 2024 keine Umsatzsteuererklärung mehr ab (§ 18 Abs. 3 UStG), wie in den Fristen
      geschuldet: !kleinunternehmer || year < 2024,
      sent: sent("ust"),
      submitted: ustVermerk,
      erklaert: ustZeilen,
      anzeige: ustAnzeige,
    },
    euer: {
      ...euer,
      issues: [...base, ...euerIssues(company, euer, { vermerkt: euerVermerk !== null }), ...abweichungHinweis("euer", euerZeilen, euerVermerk)],
      sent: euerAbgabe,
      iabBerichtigung,
      submitted: euerVermerk,
      erklaert: euerZeilen,
    },
    // Nur im Einzelunternehmen: Der Gewinn einer GbR steht in der Feststellung, eine GmbH oder UG zahlt keine Einkommensteuer
    est: isEinzelunternehmen(company.rechtsform)
      ? ({
          einkunftsart: company.einkunftsart,
          taetigkeit: company.taetigkeit,
          gewinn: euer.gewinn,
          issues: estGewinnIssues(company, euer, year, today),
        } satisfies EstGewinn)
      : null,
    history,
    versteuerung: await versteuerungForYear(year),
    rechtsform: company.rechtsform,
  };
}

export interface AnnualSubmitOptions {
  kind: "validate" | "test" | "send";
  pin?: string;
  berichtigung?: boolean;
  herstellerId?: string;
  today: string;
}

/** Prüft oder übermittelt eine Jahreserklärung über das ELSTER-Gateway; jeder Versuch wird mit XML und Werten gespeichert. */
export function submitAnnual(actor: string, form: AnnualForm, year: number, client: ElsterClient, options: AnnualSubmitOptions): Promise<ElsterResult> {
  return uebermitteln(client, {
    sperre: `haben.jahreserklaerung.${form}.${year}`,
    vorgang: options.kind,
    herstellerId: options.herstellerId,
    pin: options.pin,
    vorbereiten: ({ test, herstellerId }) => prepare(form, year, options, test, herstellerId),
    protokollieren: (result, xml, { figures, correctsId }) =>
      withActor(actor, (tx) =>
        tx.insert(schema.annualSubmissions).values({
          form,
          year,
          kind: options.kind,
          ok: result.ok,
          code: result.code,
          message: result.message,
          transferTicket: result.transferTicket ?? null,
          figures,
          correctsId,
          requestXml: xml,
          responseXml: result.responseXml,
          serverResponseXml: result.serverResponseXml,
          protocolPdf: result.pdf ? Buffer.from(result.pdf) : null,
        }),
      ),
  });
}

/** Unter der Sendesperre: Prüfungen, schon übermittelt?, XML und die gespeicherten Werte */
async function prepare(form: AnnualForm, year: number, options: AnnualSubmitOptions, test: boolean, herstellerId: string) {
  // Eine außerhalb von Haben abgegebene Erklärung ersetzt die Echtübermittlung; beides zugleich wäre eine doppelte Abgabe
  if (options.kind === "send") {
    const [vermerkt] = await db
      .select({ id: schema.annualSubmissions.id })
      .from(schema.annualSubmissions)
      .where(and(eq(schema.annualSubmissions.form, form), eq(schema.annualSubmissions.year, year), eq(schema.annualSubmissions.kind, "vermerk")));
    if (vermerkt) throw new AnnualError("Die Erklärung ist außerhalb von Haben abgegeben; eine Übermittlung aus Haben ist nicht mehr vorgesehen.");
  }
  const checked = await checkAnnual(form, year, options.today);
  const [already] = await db
    .select({ id: schema.annualSubmissions.id })
    .from(schema.annualSubmissions)
    .where(
      and(
        eq(schema.annualSubmissions.form, form),
        eq(schema.annualSubmissions.year, year),
        eq(schema.annualSubmissions.kind, "send"),
        eq(schema.annualSubmissions.ok, true),
        abgabeNichtErsetzt,
      ),
    )
    .orderBy(desc(schema.annualSubmissions.createdAt), desc(schema.annualSubmissions.id))
    .limit(1);
  if (options.berichtigung) {
    if (form !== "euer" || !already) throw new AnnualError("Es gibt keine übermittelte Anlage EÜR für diese Berichtigung.");
    if (!iabBerichtigungNoetig(await gesendeteEuerWerte(already.id), (checked.data as EuerYear).figures)) {
      throw new AnnualError("Seit der letzten Übermittlung haben sich keine IAB-Werte geändert.");
    }
  } else if (already && options.kind === "send") {
    throw new AnnualError("Diese Erklärung ist schon übermittelt. Eine Berichtigung geht über das ELSTER-Portal.");
  }
  const { xml, daten: figures } = await annualXml(form, year, checked, test, herstellerId);
  return { xml, daten: { figures, correctsId: options.berichtigung ? already!.id : null } };
}

type Checked = { company: Awaited<ReturnType<typeof loadCompany>>; data: UstYear | EuerYear };

/** Firmendaten und Werte des Jahres; Fehler aus den Prüfungen brechen ab */
export async function checkAnnual(form: AnnualForm, year: number, today: string): Promise<Checked> {
  const company = await loadCompany();
  if (form !== "ust" && company.rechtsform === "gbr") {
    throw new AnnualError("Für die GbR stehen die Anlage EÜR und der Gewinn je Gesellschafter unter Feststellung zur Übernahme nach Mein ELSTER bereit.");
  }
  // Eine Kapitalgesellschaft bilanziert und zahlt Körperschaftsteuer: keine Anlage EÜR
  if (form !== "ust" && isKapitalgesellschaft(company.rechtsform)) {
    throw new AnnualError(`${company.rechtsform === "ug" ? "Eine UG" : "Eine GmbH"} gibt keine Anlage EÜR ab.`);
  }
  const data = form === "ust" ? await ustYear(year) : await euerYear(year);
  const formIssues = form === "ust" ? ustIssues(await kleinunternehmerForYear(year), data as UstYear, year) : euerIssues(company, data as EuerYear);
  const issues = [...yearIssues(year, today), ...companyIssues(company).map((text): Issue => ({ tone: "fehler", text })), ...formIssues].filter(
    (i) => i.tone === "fehler",
  );
  if (issues.length > 0) throw new AnnualError(issues.map((i) => i.text).join(" "));
  return { company, data };
}

/** Das XML der Erklärung und die Werte, die mit einem Versuch gespeichert werden */
export async function annualXml(form: AnnualForm, year: number, { company, data }: Checked, test: boolean, herstellerId: string) {
  const common = {
    year,
    steuernummer13: toElsterSteuernummer(company.steuernummer, company.bundesland!),
    bundesland: company.bundesland!,
    absender: { name: company.name, strasse: company.strasse, plz: company.plz, ort: company.ort },
    herstellerId,
    produktVersion: PRODUKT_VERSION,
    test,
  };
  let xml: string;
  let figures: Record<string, unknown>;
  if (form === "ust") {
    const ust = data as UstYear;
    // Die Erklärung geht im Folgejahr raus; maßgeblich ist die Versteuerung des Jahres, nicht die aktuelle
    xml = buildUstErklaerungXml({ ...common, versteuerung: await versteuerungForYear(year), figures: ust.figures });
    figures = { ...ust.figures, steuer: ust.steuer, abschluss: ust.abschluss };
  } else {
    const euer = data as EuerYear;
    xml = buildEuerXml({
      ...common,
      allgemein: { artDesBetriebs: company.taetigkeit.trim(), einkunftsart: company.einkunftsart! },
      figures: euer.figures,
      anlagen: euer.anlagen,
      tagespauschaleAusschluss: euer.tagespauschaleAusschluss.betrag,
    });
    figures = { ...euer.figures, gewinn: euer.gewinn, anlagen: euer.anlagen, [ZEHN_TAGE_REGEL]: euer.zehnTage };
  }

  return { xml, daten: figures };
}

export async function loadAnnualProtocol(id: string) {
  const [row] = await db
    .select({ form: schema.annualSubmissions.form, year: schema.annualSubmissions.year, pdf: schema.annualSubmissions.protocolPdf })
    .from(schema.annualSubmissions)
    .where(eq(schema.annualSubmissions.id, id));
  if (!row?.pdf) return null;
  const name = {
    ust: "Umsatzsteuererklaerung",
    euer: "EUER",
    est: "Einkommensteuererklaerung",
    kst: "Koerperschaftsteuererklaerung",
    gewst: "Gewerbesteuererklaerung",
    ebilanz: "E-Bilanz",
  }[row.form];
  return { pdf: row.pdf, filename: `${name}-${row.year}-Protokoll.pdf` };
}
