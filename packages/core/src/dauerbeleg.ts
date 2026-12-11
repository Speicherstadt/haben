/**
 * Dauerbelege: wiederkehrende Ausgaben (Miete, Versicherung, Leasing, Abos) einmal als Vorlage erfasst; Haben legt daraus
 * im Intervall Eingangsbelege an. Termine wie bei wiederkehrenden Rechnungen (recurring.ts): Ankertag, der 31. wird in
 * kürzeren Monaten zum Monatsende und springt danach zurück, verpasste Termine werden nachgeholt.
 */
import { verweisIssues } from "./beleg-positionen.ts";
import { EXPENSE_CATEGORIES, hatEigenschaft, PRIVATENTNAHME, type ExpenseCategory } from "./kontenplan.ts";
import { flaecheIssues, type Allocation } from "./privatanteil-flaeche.ts";
import { taxIncluded, type BasisPoints, type Cents } from "./money.ts";
import { type Recurrence, recurrenceParts } from "./recurrence.ts";
import { fillPlaceholders, recurrenceDueDates, nextRecurrenceDate } from "./recurring.ts";

/** aktiv = legt Belege an, pausiert = vorübergehend nicht, beendet = endgültig (Enddatum erreicht oder von Hand) */
export const DAUERBELEG_STATUS = {
  aktiv: "aktiv",
  pausiert: "pausiert",
  beendet: "beendet",
} as const;

export type DauerbelegStatus = keyof typeof DAUERBELEG_STATUS;

export const DAUERBELEG_STATUS_KEYS = Object.keys(DAUERBELEG_STATUS) as [DauerbelegStatus, ...DauerbelegStatus[]];

export interface DauerbelegTermine {
  nextDate: string;
  /** Dauer nach ISO 8601 wie bei wiederkehrenden Rechnungen (recurrence.ts, #1691) */
  recurrence: Recurrence;
  anchorDay: number;
  endDate: string | null;
}

/**
 * Eine Zeile der Vorlage (#1975): eine Position des erzeugten Belegs. Ohne eigene Kategorie gilt die Kategorie der
 * Vorlage. Den Privatanteil trägt eine eigene Zeile mit der Kategorie `privatentnahme`.
 */
export interface DauerbelegBetrag {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  /** Kategorie der Position; fehlt, gilt die Kategorie der Vorlage */
  category?: ExpenseCategory | null;
  /** Freie Beschreibung der Position, wie am Beleg (#1975) */
  description?: string;
  /** Stabiler Schlüssel der Zeile (UUID), auf den ein Privatanteil verweist; bleibt, wenn sich Zeilen verschieben */
  key?: string;
  /** Nur an einer Entnahme: Schlüssel der Zeile, zu der sie gehört (wie `document_splits.parent_id` am Beleg) */
  parentKey?: string | null;
  /**
   * Nur an einer Entnahme: wie ihr Betrag entstand (#2812), gleiche Form wie `document_splits.allocation` (#2796). Der Lauf
   * gibt sie an die Position des Belegs weiter; fehlt sie, ist der Privatanteil wie bisher ein Betrag ohne Herkunft.
   */
  allocation?: Allocation | null;
}

/** Eine Position der Vorlage, wie der erzeugte Beleg sie als Zeile bekommt (#1975) */
export interface DauerbelegPosition {
  category: ExpenseCategory | null;
  description: string;
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  /** Nur an einem Privatanteil: Platz (ab 1) seiner Position in derselben Liste (schreibePositionen, verweisIssues) */
  parentId?: number;
  /** Nur an einem Privatanteil: die Fläche, aus der ihr Betrag entstand (#2812) */
  allocation?: Allocation | null;
}

const mitBetrag = (a: { net: Cents; tax: Cents }) => a.net !== 0 || a.tax !== 0;

const vorlagenKategorie = (category: string): ExpenseCategory | null => (Object.hasOwn(EXPENSE_CATEGORIES, category) ? (category as ExpenseCategory) : null);

/**
 * Die Positionen, die der Beleg zu einem Termin bekommt (#1975): die Zeilen der Vorlage mit Betrag, wie bisher der Lauf.
 * Eine Zeile ohne Betrag bleibt nur, wenn eine Entnahme mit Betrag auf sie verweist (`parentKey`), wie sie die Aufteilung
 * nach Prozent bei einem Privatanteil von 100 % ergab. Ohne jeden Betrag bleiben alle Zeilen, damit der Beleg seine
 * Kategorie behält.
 */
export function dauerbelegPositionen(vorlage: { category: string; amounts: readonly DauerbelegBetrag[] }): DauerbelegPosition[] {
  const mitVerweis = new Set(vorlage.amounts.filter((a) => a.parentKey && mitBetrag(a)).map((a) => a.parentKey));
  const zeilen = vorlage.amounts.some(mitBetrag)
    ? vorlage.amounts.filter((a) => mitBetrag(a) || (a.key !== undefined && mitVerweis.has(a.key)))
    : vorlage.amounts;
  return alsPositionen(vorlage, zeilen);
}

/**
 * Alle Zeilen als Positionen, auch die ohne Betrag (#2812): Was der Lauf nicht mitnimmt, wird trotzdem geprüft — sonst
 * hinge eine Fläche an einer Zeile, die gespeichert wird, aber auf keinem Beleg steht.
 */
export function alleDauerbelegPositionen(vorlage: { category: string; amounts: readonly DauerbelegBetrag[] }): DauerbelegPosition[] {
  return alsPositionen(vorlage, vorlage.amounts);
}

function alsPositionen(vorlage: { category: string }, zeilen: readonly DauerbelegBetrag[]): DauerbelegPosition[] {
  const kategorie = vorlagenKategorie(vorlage.category);
  const platz = new Map(zeilen.flatMap((a, i) => (a.key ? [[a.key, i + 1] as const] : [])));
  return zeilen.map((a) => {
    const parentId = a.parentKey ? platz.get(a.parentKey) : undefined;
    return {
      category: a.category ?? kategorie,
      description: a.description ?? "",
      taxRate: a.taxRate,
      net: a.net,
      tax: a.tax,
      ...(parentId === undefined ? {} : { parentId }),
      ...(a.allocation ? { allocation: a.allocation } : {}),
    };
  });
}

/**
 * Was gegen die Verweise der Privatanteile einer Vorlage spricht (#1975): Schlüssel je Zeile höchstens einmal, ein
 * Verweis auf eine vorhandene Zeile, sonst dieselben Regeln wie am Beleg (verweisIssues): nur an einer Entnahme, auf
 * eine Zeile, die selbst keine Entnahme ist, mit demselben Satz, höchstens ein Anteil je Zeile.
 */
function verweisProbleme(amounts: readonly DauerbelegBetrag[]): string[] {
  const keys = amounts.flatMap((a) => (a.key ? [a.key] : []));
  if (new Set(keys).size !== keys.length) return ["Jede Position der Vorlage braucht einen eigenen Schlüssel."];
  const platz = new Map(amounts.flatMap((a, i) => (a.key ? [[a.key, i + 1] as const] : [])));
  // Ein Verweis auf keine Zeile wird Platz 0: verweisIssues nennt ihn wie einen Verweis ins Leere am Beleg
  const positionen = amounts.map((a) => ({ category: a.category ?? null, taxRate: a.taxRate, parentId: a.parentKey ? (platz.get(a.parentKey) ?? 0) : null }));
  return verweisIssues(positionen).map((issue) => issue.replace("dieses Belegs", "dieser Vorlage"));
}

/**
 * Periode eines Termins: bei Monaten der Monatserste. Je Vorlage und Periode entsteht höchstens ein Beleg (eindeutiger
 * Index), auch wenn der nächste Termin von Hand auf einen anderen Tag im selben Monat verschoben wird. Bei Wochen liegen
 * mehrere Termine in einem Monat; dort ist die Periode der Termin selbst.
 */
export function dauerbelegPeriode(termin: string, recurrence: Recurrence): string {
  return recurrenceParts(recurrence).weeks === null ? `${termin.slice(0, 7)}-01` : termin;
}

/**
 * Platzhalter in Vertragsnummer, Notiz und Beschreibung der Positionen (#2855), dieselben wie bei wiederkehrenden Rechnungen
 * (RECURRING_PLACEHOLDERS). Bezug ist der Termin, wie das Rechnungsdatum einer wiederkehrenden Rechnung ohne
 * Leistungszeitraum: Ob ein Abo den Monat davor oder danach abdeckt, weiß die Vorlage nicht.
 */
export function dauerbelegText(text: string, termin: string): string {
  return fillPlaceholders(text, { from: termin, to: termin });
}

/** Alle fälligen Termine bis einschließlich heute, höchstens bis zum Enddatum; verpasste werden nachgeholt */
export function faelligeTermine(vorlage: DauerbelegTermine, heute: string): string[] {
  return recurrenceDueDates(vorlage.nextDate, vorlage.recurrence, vorlage.anchorDay, heute, vorlage.endDate);
}

/** Termin nach dem angegebenen: Monate am Ankertag, Wochen plus 7, 14 oder 28 Tage */
export function folgeTermin(termin: string, vorlage: Pick<DauerbelegTermine, "recurrence" | "anchorDay">): string {
  return nextRecurrenceDate(termin, vorlage.recurrence, vorlage.anchorDay);
}

/** Die nächsten Termine für die Vorschau, höchstens bis zum Enddatum */
export function vorschauTermine(vorlage: DauerbelegTermine, anzahl: number): string[] {
  return termineAb(vorlage.nextDate, vorlage, anzahl);
}

/** Bis zu `anzahl` Termine ab `termin`, höchstens bis zum Enddatum; die Vorschau zeigt wenige, so bleibt die Tiefe klein */
function termineAb(termin: string, vorlage: DauerbelegTermine, anzahl: number): string[] {
  const weiter = anzahl > 0 && (!vorlage.endDate || termin <= vorlage.endDate);
  return weiter ? [termin, ...termineAb(folgeTermin(termin, vorlage), vorlage, anzahl - 1)] : [];
}

/**
 * Erster Termin am oder nach dem Stichtag. Beim Fortsetzen nach einer Pause: Termine, die in die Pause fielen, legt
 * Haben nicht an (etwa mietfreie Monate); wer sie doch will, setzt den nächsten Termin zurück.
 */
export function terminAbStichtag(vorlage: Pick<DauerbelegTermine, "nextDate" | "recurrence" | "anchorDay">, stichtag: string): string {
  // Höchstens 1200 Folgetermine (monatlich 100 Jahre), falls der Stichtag nie erreicht wird; ab dem Stichtag bleibt der Termin stehen
  return Array.from({ length: 1200 }).reduce<string>((termin) => (termin < stichtag ? folgeTermin(termin, vorlage) : termin), vorlage.nextDate);
}

/** Fällig am: Termin plus Zahlungsziel in Tagen (0 = am Termin) */
export function dauerbelegFaellig(termin: string, tage: number): string {
  const date = new Date(`${termin}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + tage);
  return date.toISOString().slice(0, 10);
}

/** Was gegen die Vorlage spricht; leere Liste = in Ordnung */
export function dauerbelegProbleme(vorlage: {
  nextDate: string;
  endDate: string | null;
  category: string;
  amounts: DauerbelegBetrag[];
  /** Das hinterlegte Dokument weist die Umsatzsteuer gesondert aus (Dauerrechnung, Vertrag mit Steuerbetrag) */
  taxShown: boolean;
  /** Das Dokument nennt nur Endbetrag und Steuersatz, höchstens 250 € je Termin: Kleinbetragsrechnung (#1101) */
  kleinbetrag: boolean;
}): string[] {
  const probleme: string[] = [];
  if (vorlage.endDate && vorlage.endDate < vorlage.nextDate) probleme.push("Das Ende liegt vor dem nächsten Termin.");
  // Welche Kategorie kein Dauerbeleg sein kann, sagt der Steckbrief (kontenplan.ts); heute nur das Anlagegut
  if (Object.hasOwn(EXPENSE_CATEGORIES, vorlage.category) && !hatEigenschaft(vorlage.category, "dauerbeleg")) {
    probleme.push(
      vorlage.category === "anlage"
        ? "Anlagegüter werden nicht als Dauerbeleg erfasst, sondern einzeln mit Abschreibung."
        : "Diese Kategorie lässt sich nicht als Dauerbeleg erfassen.",
    );
  }
  if (vorlage.amounts.length === 0 || vorlage.amounts.every((a) => a.net === 0 && a.tax === 0)) probleme.push("Beträge fehlen.");
  if (vorlage.amounts.some((a) => a.net < 0 || a.tax < 0)) probleme.push("Dauerbelege sind Ausgaben; Gutschriften erfasst du als einzelnen Beleg.");
  // Ein Satz steht je Kategorie einmal: neben der betrieblichen Zeile darf eine Entnahmezeile denselben Satz tragen (#1975)
  const jeKategorie = vorlage.amounts.map((a) => `${a.category ?? "vorlage"}|${a.taxRate}`);
  if (new Set(jeKategorie).size !== jeKategorie.length) probleme.push("Jeder Steuersatz nur einmal je Kategorie.");
  // Eine Zeile mit eigener Kategorie ist eine Position; sie muss als Dauerbeleg zulässig sein
  if (
    vorlage.amounts.some(
      (a) =>
        a.category !== undefined &&
        a.category !== null &&
        a.category !== PRIVATENTNAHME &&
        (!Object.hasOwn(EXPENSE_CATEGORIES, a.category) || !hatEigenschaft(a.category, "dauerbeleg")),
    )
  )
    probleme.push("Eine Position der Vorlage hat eine Kategorie, die es als Dauerbeleg nicht gibt.");
  if (vorlage.amounts.some((a) => a.category === PRIVATENTNAHME) && !vorlage.amounts.some((a) => a.category !== undefined && a.category !== PRIVATENTNAHME))
    probleme.push("Eine Entnahmezeile braucht mindestens eine betriebliche Position.");
  probleme.push(...verweisProbleme(vorlage.amounts));
  // Die Fläche gehört an die Entnahme und muss zu ihrer Ausgangsposition passen (#2812); dieselbe Prüfung wie am Beleg.
  // Geprüft wird jede Zeile, auch eine ohne Betrag: Der Lauf nimmt die zwar nicht mit, gespeichert würde sie trotzdem
  probleme.push(...flaecheIssues(alleDauerbelegPositionen(vorlage)));
  if (vorlage.kleinbetrag) {
    probleme.push(...kleinbetragProbleme(vorlage));
    return probleme;
  }
  // § 15 Abs. 1 Nr. 1 UStG: Vorsteuer nur aus einer Rechnung mit gesondert ausgewiesener Steuer (§ 14 Abs. 4 Nr. 8 UStG);
  // ein Vertrag gilt als Rechnung, wenn er die Angaben enthält (UStAE 14.1 Abs. 2)
  if (!vorlage.taxShown && vorlage.amounts.some((a) => a.tax !== 0)) probleme.push(VORSTEUER_HINWEIS);
  return probleme;
}

/** Höchstbetrag einer Kleinbetragsrechnung, brutto (§ 33 UStDV) */
export const KLEINBETRAG_GRENZE: Cents = 25_000;

export const KLEINBETRAG_HINWEIS =
  "Eine Kleinbetragsrechnung geht nur bis 250 € brutto je Termin (§ 33 UStDV). Darüber braucht es ein Dokument, das die Umsatzsteuer gesondert ausweist.";

export const KLEINBETRAG_AUFTEILUNG = "Bei einer Kleinbetragsrechnung teilt Haben den Endbetrag je Satz in Netto und Steuer auf (§ 35 Abs. 1 UStDV).";

/**
 * Kleinbetragsrechnung am Dauerbeleg (#1101): Der Vertrag nennt nur Endbetrag und Steuersatz. Mit den Zahlungsbelegen ist
 * er die Rechnung über die einzelne Teilleistung (§ 31 Abs. 1 UStDV, UStAE 14.5 Abs. 17); deren Gesamtbetrag ist der Betrag
 * je Termin und darf 250 € nicht übersteigen (§ 33 UStDV, UStAE 14.6 Abs. 1). Die Vorsteuer ist die Aufteilung des
 * Endbetrags je Satz (§ 35 Abs. 1 UStDV), kaufmännisch gerundet wie am Beleg (`taxIncluded`).
 */
function kleinbetragProbleme(vorlage: { taxShown: boolean; amounts: DauerbelegBetrag[] }): string[] {
  if (vorlage.taxShown) return ["Entweder weist das Dokument die Steuer aus, oder es ist eine Kleinbetragsrechnung."];
  const probleme: string[] = [];
  // Aufgeteilt wird der Endbetrag je Satz (§ 35 Abs. 1 UStDV): Eine umgestellte Entnahme teilt den Satz mit ihrer Zeile.
  // Je Zeile aufgeteilt geht ebenso, wie vor der Umstellung; die Abweichung ist höchstens ein Cent je Zeile
  const aufgeteilt = (zeilen: readonly { net: Cents; tax: Cents }[], rate: BasisPoints) => {
    const summe = zeilen.reduce((s, a) => ({ net: s.net + a.net, tax: s.tax + a.tax }), { net: 0, tax: 0 });
    return summe.tax === taxIncluded(summe.net + summe.tax, rate) || zeilen.every((a) => a.tax === taxIncluded(a.net + a.tax, rate));
  };
  const saetze = new Set(vorlage.amounts.map((a) => a.taxRate));
  if (
    [...saetze].some(
      (rate) =>
        !aufgeteilt(
          vorlage.amounts.filter((a) => a.taxRate === rate),
          rate,
        ),
    )
  )
    probleme.push(KLEINBETRAG_AUFTEILUNG);
  if (dauerbelegSummen(vorlage.amounts).gross > KLEINBETRAG_GRENZE) probleme.push(KLEINBETRAG_HINWEIS);
  return probleme;
}

/** Hinweis, wenn das Dokument keine Umsatzsteuer ausweist */
export const VORSTEUER_HINWEIS =
  "Vorsteuer nur mit einem Dokument, das die Umsatzsteuer gesondert ausweist (Dauerrechnung oder Vertrag mit Steuerbetrag) oder als Kleinbetragsrechnung bis 250 € je Termin Endbetrag und Steuersatz nennt. Sonst den Betrag mit 0 % erfassen.";

/** Summen der Beträge: Netto, Steuer, Brutto */
export function dauerbelegSummen(amounts: DauerbelegBetrag[]): { net: Cents; tax: Cents; gross: Cents } {
  const net = amounts.reduce((s, a) => s + a.net, 0);
  const tax = amounts.reduce((s, a) => s + a.tax, 0);
  return { net, tax, gross: net + tax };
}
