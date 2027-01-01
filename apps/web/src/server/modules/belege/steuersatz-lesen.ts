import {
  formatDecimal,
  formatEuro,
  formatTaxRate,
  isCustomRate,
  LAENDER,
  landName,
  normalizeUstId,
  parsePercent,
  parseTaxRate,
  ustIdAufbauProblem,
  ustIdProblem,
  type BasisPoints,
  type Cents,
} from "@haben/core";

/*
 * Ausgelesene Steuersätze (#2805): vom Dezimaltext der KI in Basispunkte, dazu die Hinweise am Beleg, die für die KI-Auslesung
 * und die E-Rechnung gleich lauten. Ob ein Satz gebucht werden darf, entscheidet customRateProblem, nicht die Auslesung.
 */

/** Ein gedruckter Satz braucht nur wenige Zeichen; längeren Text aus der Antwort der KI liest Haben gar nicht erst */
const MAX_ZEICHEN = 20;

/** „4,9“, „4.90“ oder „4,9 %“ → 490; null, wenn der Satz fehlt, nicht lesbar ist oder über 25 % liegt. Nie ein Ersatz wie 0 % */
export function satzAusText(text: string): BasisPoints | null {
  if (text.length > MAX_ZEICHEN) return null;
  const gelesen = parseTaxRate(text);
  return "rate" in gelesen ? gelesen.rate : null;
}

/** Betrag in der Währung des Belegs für die Hinweise: „12,00 €“, sonst „12,00 CHF“ */
export const belegbetrag = (currency: string) => (cents: Cents) => (currency === "EUR" ? formatEuro(cents) : `${formatDecimal(cents)} ${currency}`);

type Zeilenbetrag = { net: Cents; tax: Cents };
const nettoUndSteuer = ({ net, tax }: Zeilenbetrag, betrag: (cents: Cents) => string) => `: netto ${betrag(net)}, Steuer ${betrag(tax)}`;
const nichtUnterstuetzt = (rate: BasisPoints) => `Steuersatz ${formatTaxRate(rate)} wird nicht unterstützt`;
const NICHT_LESBAR = "Steuersatz nicht lesbar";
const KEINE_VORSTEUER = "Ausländische Umsatzsteuer, etwa aus Österreich, ist keine Vorsteuer";
/** Halbsatz im Hinweis zum eigenen Satz; ohne Vorsteuerabzug zeigt das Formular keinen Haken (`hinweiseAmBeleg`) */
const HAKEN = "; dann setz den Haken unter den Positionen";
/** Daran erkennt `hinweiseAmBeleg` den Hinweis zu ausländischer Steuer; der Anfang könnte auch in einer Anmerkung der KI stehen */
const FRAGE_AUSLAND = "Ist das deutsche Umsatzsteuer? Ausländische ist keine Vorsteuer";
/** Bei § 13b und Erwerb nimmt das Buchen nur 19 und 7 % an, unabhängig vom Datum (taxRatesOn) */
const DEUTSCHER_SATZ = "Bei § 13b und innergemeinschaftlichem Erwerb gilt der deutsche Satz: Ergänze die Position mit dem Nettobetrag zu 19 oder 7 %";
/**
 * Ausländische Umsatzsteuer und Versicherungsteuer (#4478) zählen zum Aufwand. Netto eingegeben ließe der Wechsel auf 0 %
 * die Steuer als Rest stehen, und an der gelesenen Steuer ohne Position hält das Buchen an (Belegseite, „Satz ohne Position“).
 */
export const bruttoNull = (saetze: readonly string[]) =>
  `Stell „Beträge“ auf „Brutto“, wähle den Satz 0 % und entferne in den Summen die ${saetze.length > 1 ? "Zeilen" : "Zeile"} zu ${saetze.join(" und ")}`;

const prozentAus = (text: string) => (text.length > MAX_ZEICHEN ? null : parsePercent(text));

/** Warum `satzAusText` keinen Satz ergibt, kurz für eine Belegzeile */
export function satzProblem(text: string): string {
  const rate = prozentAus(text);
  return rate === null ? NICHT_LESBAR : nichtUnterstuetzt(rate);
}

/** Hinweis zu einem Betrag mit einem Satz über 25 %: Das Formular nimmt ihn auch nicht an */
export const satzZuHochHinweis = (rate: BasisPoints, zeile: Zeilenbetrag | null, betrag: (cents: Cents) => string): string =>
  `${nichtUnterstuetzt(rate)}${zeile ? nettoUndSteuer(zeile, betrag) : ""}. Ausländische Umsatzsteuer ist keine Vorsteuer: Ergänze die Position mit dem Bruttobetrag zu 0 %`;

/** Eine Betragszeile der KI, deren Satz `satzAusText` nicht liest; ein Betrag ist null, wenn auch er nicht lesbar ist */
export interface ZeileOhneSatz {
  steuersatz: string;
  net: Cents | null;
  tax: Cents | null;
  /** Mit dem Vorzeichen der Zeile */
  brutto: Cents | null;
}

/**
 * Hinweis zu einer solchen Zeile mit dem nächsten Schritt. Er nennt den Satz, sonst läge „Rest als Position“ nahe, und das
 * nimmt den der vorigen Position. `selbstGeschuldet`: § 13b oder Erwerb ist vorgeschlagen, dort lässt sich 0 % nicht buchen.
 */
export function satzFehltHinweis({ steuersatz, net, tax }: ZeileOhneSatz, betrag: (cents: Cents) => string, selbstGeschuldet: boolean): string {
  const rate = prozentAus(steuersatz);
  const zeile = net === null || tax === null ? null : { net, tax };
  if (selbstGeschuldet) return `${satzProblem(steuersatz)}${zeile ? nettoUndSteuer(zeile, betrag) : ""}. ${DEUTSCHER_SATZ}`;
  if (rate !== null) return satzZuHochHinweis(rate, zeile, betrag);
  if (!zeile) return `${NICHT_LESBAR}. Lies ihn am Beleg ab und ergänze die Position`;
  const schritt =
    tax === 0 ? "Ergänze die Position; weist der Beleg keine Steuer aus, mit 0 %" : "Lies ihn am Beleg ab und ergänze die Position mit diesem Satz";
  return `${NICHT_LESBAR}${nettoUndSteuer(zeile, betrag)}. ${schritt}`;
}

/** Satz im Hinweistext, mit gewöhnlichem Leerzeichen wie in den übrigen Hinweisen der Auslesung: 490 → „4,9 %“ */
export const satzText = (rate: BasisPoints): string => formatTaxRate(rate).replace("\u00a0", " ");

type SatzBetrag = { taxRate: BasisPoints; tax: Cents };

/**
 * Hinweis zu eigenen Sätzen (#696), also solchen, die am Tag der Leistung (`date`) keine Vorgabe waren (§ 27 Abs. 1 UStG);
 * null ohne einen. Er verspricht nur, was customRateProblem beim Buchen zulässt: die Bestätigung nach § 24 UStG für einen
 * Satz und nur in Euro.
 */
function eigenerSatzHinweis(amounts: readonly SatzBetrag[], date: string, currency: string): string | null {
  const eigene = [...new Set(amounts.map((a) => a.taxRate).filter((rate) => isCustomRate(rate, date)))];
  if (eigene.length === 0) return null;
  const saetze = eigene.map(formatTaxRate);
  if (currency !== "EUR") return `${saetze.join(" und ")}: Ausländische Umsatzsteuer ist keine Vorsteuer. ${bruttoNull(saetze)}`;
  const bestaetigen =
    eigene.length > 1
      ? "Haben bucht höchstens einen eigenen Satz je Beleg"
      : `Vorsteuer gibt es nur, wenn das der Durchschnittssatz eines Land- oder Forstwirts ist (§\u00a024 UStG)${HAKEN}`;
  return `${saetze.join(" und ")}: ${bestaetigen}. ${KEINE_VORSTEUER}: ${bruttoNull(saetze)}`;
}

/** USt-IdNr. und Ländercode der Anschrift, wie gelesen */
export interface Rechnungssteller {
  ustId: string;
  land: string | null | undefined;
}

/** Wo das Kennzeichen der USt-IdNr. vom Ländercode abweicht: Griechenland und Nordirland, nach der Übersicht des BZSt (zm.ts in @haben/core) */
const LAND_ZUM_KENNZEICHEN: Readonly<Record<string, string>> = { EL: "GR", XI: "GB" };

/**
 * Sitz als Ländercode: laut USt-IdNr., sonst laut Anschrift; null, wenn beide kein Land nennen. Eine ausländische USt-IdNr.
 * zählt nur mit dem Aufbau ihres Mitgliedstaats (wie in igErwerbIssues), sonst käme „HRB 12345“ aus Kroatien.
 */
function sitzland({ ustId, land }: Rechnungssteller): string | null {
  const nummer = normalizeUstId(ustId);
  if (/^DE\d/.test(nummer)) return "DE";
  if ((ustIdProblem(nummer, "L") ?? ustIdAufbauProblem(nummer)) === null) {
    const kennzeichen = nummer.slice(0, 2);
    return LAND_ZUM_KENNZEICHEN[kennzeichen] ?? kennzeichen;
  }
  const code = land?.trim().toUpperCase() ?? "";
  return (LAENDER as readonly string[]).includes(code) ? code : null;
}

/**
 * Hinweis zu ausgewiesener Steuer mit einem deutschen Satz von einem Rechnungssteller im Ausland (#4480): 19 % gelten auch in
 * Zypern, 7 % sind auf den Kanaren IGIC, und Vorsteuer ist nur nach dem deutschen UStG geschuldete Steuer (UStAE 15.2 Abs. 1
 * Satz 3). Nur eine Frage, denn auch ausländische Unternehmer weisen zu Recht deutsche Umsatzsteuer aus; mit deutscher
 * USt-IdNr. entfällt er. Die übrigen Sätze nennt `eigenerSatzHinweis`.
 */
function auslandssteuerHinweis(amounts: readonly SatzBetrag[], date: string, rechnungssteller: Rechnungssteller): string | null {
  const land = sitzland(rechnungssteller);
  if (land === null || land === "DE") return null;
  const deutsche = amounts.filter((a) => a.tax !== 0 && a.taxRate !== 0 && !isCustomRate(a.taxRate, date));
  if (deutsche.length === 0) return null;
  const saetze = [...new Set(deutsche.map((a) => formatTaxRate(a.taxRate)))];
  return `Rechnungssteller im Ausland (${landName(land)}): ${FRAGE_AUSLAND}: ${bruttoNull(saetze)}`;
}

/** Die Hinweise zu den gelesenen Sätzen am Tag der Leistung (`date`), für KI-Auslesung und E-Rechnung gleich */
export function satzHinweise(amounts: readonly SatzBetrag[], date: string, currency: string, rechnungssteller: Rechnungssteller): string[] {
  return [eigenerSatzHinweis(amounts, date, currency), auslandssteuerHinweis(amounts, date, rechnungssteller)].filter((h) => h !== null);
}

/**
 * Die Hinweise der Auslesung, wie sie am Beleg stehen: ohne den zum Kurs, wenn es ihn gibt, und ohne Vorsteuerabzug ohne den
 * Haken § 24. `selbstGeschuldet`: Am Beleg ist § 13b oder Erwerb gewählt, dort lässt sich der Rat zu 0 % nicht buchen.
 */
export function hinweiseAmBeleg(
  fields: { currency: string; warnings: readonly string[] },
  mitKurs: boolean,
  vorsteuerAbzug: boolean,
  selbstGeschuldet = false,
): string[] {
  return fields.warnings
    .filter((w) => !(mitKurs && w.startsWith(`Währung ${fields.currency}`)) && !(selbstGeschuldet && w.includes(FRAGE_AUSLAND)))
    .map((w) => (vorsteuerAbzug ? w : w.replace(HAKEN, "")));
}
