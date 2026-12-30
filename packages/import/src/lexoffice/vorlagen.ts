import { type Cents, kalenderjahr, type Millis, type Recurrence, type ServicePeriodMode, TAX_RATES, type TaxTreatment, terminAbStichtag } from "@haben/core";
import { parseImportUnit } from "../csv-import/values.ts";
import { lexDate, lexToBasisPoints, lexToCents } from "./map.ts";
import type { LexRecurringTemplate } from "./types.ts";

/*
 * Serienvorlagen aus Lexware Office (GET /recurring-templates, https://developers.lexware.io/docs/, „Recurring Templates
 * Endpoint“) als Vorlagen von Haben. Sie kommen immer pausiert an (importRecurringPaused), damit in der Übergangszeit
 * nicht Lexware Office und Haben dieselbe Rechnung schicken. Gebaut nach der Doku, noch an keinem echten Konto gelaufen.
 */

export interface LexRecurringLine {
  description: string;
  detail: string;
  itemNumber: string;
  quantity: Millis;
  unit: string;
  /** Netto oder brutto nach priceMode */
  unitPrice: Cents;
  taxRate: (typeof TAX_RATES)[number];
  textAfter: string;
}

export interface LexRecurringMappedTemplate {
  name: string;
  intro: string;
  note: string;
  taxTreatment: TaxTreatment;
  priceMode: "netto" | "brutto";
  lines: LexRecurringLine[];
  recurrence: Recurrence;
  anchorDay: number;
  nextDate: string;
  endDate: string | null;
  servicePeriod: ServicePeriodMode;
}

export type LexRecurringMapped =
  | {
      ok: true;
      template: LexRecurringMappedTemplate;
      contactLexofficeId: string | null;
      /** null: in Lexware Office keins oder eins, das Haben nicht kennt; dann gilt das der Firma */
      paymentTermDays: number | null;
      hints: string[];
    }
  | { ok: false; reason: string };

export interface LexRecurringOptions {
  /** Eigene Einheiten aus Haben (#748), wie beim CSV-Import */
  units: readonly string[];
  /** Die Firma ist Kleinunternehmer (§ 19 UStG); Lexware Office nennt solche Rechnungen nur „vatfree“ */
  smallBusiness: boolean;
  today: string;
}

type LineItem = NonNullable<LexRecurringTemplate["lineItems"]>[number];
type Settings = NonNullable<LexRecurringTemplate["recurringTemplateSettings"]>;

const INTERVALS = new Map<string, Recurrence>([
  ["WEEKLY", "P1W"],
  ["BIWEEKLY", "P2W"],
  ["MONTHLY", "P1M"],
  ["QUARTERLY", "P3M"],
  ["BIANNUALLY", "P6M"],
  ["ANNUALLY", "P1Y"],
]);

/** Zuordnung wie beim Übernehmen offener Posten (archiv/legacy-import-tax.ts); „vatfree“ behandelt taxTreatmentOf */
const TAX_TYPES = new Map<string, TaxTreatment>([
  ["net", "regulaer"],
  ["gross", "regulaer"],
  ["intraCommunitySupply", "ig_lieferung"],
  ["constructionService13b", "bauleistung_13b"],
  ["externalService13b", "reverse_charge"],
  ["thirdPartyCountryService", "drittland"],
  ["thirdPartyCountryDelivery", "ausfuhr"],
]);

const PAYMENT_TERM_MAX = 120;
const text = (value: string | null | undefined) => value?.trim() ?? "";
/** Für Hinweise: 2031-12-31 → 31.12.2031 */
const germanDate = (date: string) => date.split("-").reverse().join(".");
const decimal = (value: number) => String(value).replace(".", ",");

const clip = (value: string, max: number, hints: string[], what: string) => {
  if (value.length <= max) return value;
  hints.push(`${what} war länger als ${max} Zeichen und ist gekürzt.`);
  return value.slice(0, max);
};

export const isLexRecurringEnded = (settings: { executionStatus?: string | null } | null | undefined) => settings?.executionStatus === "ENDED";

function taxTreatmentOf(raw: LexRecurringTemplate, smallBusiness: boolean, hints: string[]): { treatment: TaxTreatment } | { reason: string } {
  const type = text(raw.taxConditions?.taxType);
  // distanceSales und electronicServices: Umsatzsteuer eines anderen EU-Staats
  if (text(raw.taxConditions?.taxSubType))
    return { reason: "Fernverkauf oder elektronische Leistung an Privatkunden in der EU (OSS). Bitte von Hand anlegen." };
  const vatfree = smallBusiness ? "kleinunternehmer" : "steuerfrei";
  const treatment = type === "vatfree" ? vatfree : TAX_TYPES.get(type);
  if (!treatment) return { reason: `Steuerart „${type}“ ist nicht eindeutig zuzuordnen. Bitte von Hand anlegen.` };
  if (treatment === "steuerfrei") hints.push("Umsatzsteuer: in Lexware Office steuerfrei, ohne Grund in den Daten. Steuerart und Befreiungsgrund prüfen.");
  else if (treatment !== "regulaer") hints.push(`Umsatzsteuer: Steuerart „${type}“ aus Lexware Office übernommen. Prüfen.`);
  return { treatment };
}

/** Eine Position; ein Text nennt den Grund, warum sie nicht übernehmbar ist */
function lineOf(item: LineItem, n: number, gross: boolean, treatment: TaxTreatment, units: readonly string[], hints: string[]): LexRecurringLine | string {
  const percent = item.unitPrice?.taxRatePercentage;
  if (percent == null) return `Position ${n}: Steuersatz fehlt.`;
  const taxRate = lexToBasisPoints(percent);
  if (!(TAX_RATES as readonly number[]).includes(taxRate)) return `Position ${n}: Steuersatz ${decimal(percent)} % gibt es in Haben nicht.`;
  if (treatment !== "regulaer" && taxRate !== 0) return `Position ${n}: Steuersatz ${decimal(percent)} % und Steuerart widersprechen sich.`;
  if (item.discountPercentage) return `Position ${n}: Rabatt, wiederkehrende Rechnungen in Haben kennen keine Rabatte.`;
  const price = gross ? item.unitPrice?.grossAmount : item.unitPrice?.netAmount;
  if (price == null) return `Position ${n}: Preis fehlt.`;
  // Lexware Office erlaubt bei Preis und Menge vier Nachkommastellen
  const unitPrice = lexToCents(price);
  if (Math.abs(price * 100 - unitPrice) > 1e-6)
    hints.push(`Position ${n}: Einzelpreis ${decimal(price)} hat Bruchteile von Cent, auf den Cent gerundet. Preis prüfen.`);
  const amount = item.quantity ?? 0;
  const quantity = Math.round(amount * 1000);
  if (quantity < 1) return `Position ${n}: Menge ${decimal(amount)} ist nicht übernehmbar.`;
  if (Math.abs(amount * 1000 - quantity) > 1e-6) hints.push(`Position ${n}: Menge ${decimal(amount)} ist auf drei Nachkommastellen gerundet. Menge prüfen.`);
  const unit = parseImportUnit(text(item.unitName), units);
  if (!unit.ok) hints.push(`Position ${n}: Einheit „${text(item.unitName)}“ kennt Haben nicht, als „Stk.“ übernommen.`);
  return {
    description: clip(text(item.name) || "Position", 500, hints, `Bezeichnung der Position ${n}`),
    detail: clip(text(item.description), 2000, hints, `Text der Position ${n}`),
    itemNumber: "",
    quantity,
    unit: unit.ok ? unit.value : "Stk.",
    unitPrice,
    taxRate: taxRate as (typeof TAX_RATES)[number],
    textAfter: "",
  };
}

/** Textpositionen werden Textzeilen nach der Position davor; vor der ersten Position gehören sie in die Einleitung */
function linesOf(raw: LexRecurringTemplate, treatment: TaxTreatment, units: readonly string[], hints: string[]) {
  const gross = raw.taxConditions?.taxType === "gross";
  const lines: LexRecurringLine[] = [];
  const intro: string[] = [];
  for (const item of raw.lineItems ?? []) {
    if (item.type === "text") {
      const note = [text(item.name), text(item.description)].filter(Boolean).join("\n");
      const previous = lines.at(-1);
      if (previous) previous.textAfter = [previous.textAfter, note].filter(Boolean).join("\n");
      else if (note) intro.push(note);
      continue;
    }
    const line = lineOf(item, lines.length + 1, gross, treatment, units, hints);
    if (typeof line === "string") return line;
    lines.push(line);
  }
  if (lines.length === 0) return "Die Vorlage hat keine Positionen.";
  for (const [i, line] of lines.entries()) line.textAfter = clip(line.textAfter, 2000, hints, `Text nach Position ${i + 1}`);
  return { lines, intro };
}

const dayOf = (date: string) => Number(date.slice(8, 10));
const isMonthEnd = (date: string) => new Date(Date.UTC(kalenderjahr(date), Number(date.slice(5, 7)), 0)).getUTCDate() === dayOf(date);

/**
 * Nächster Termin ab heute: Ein Termin in der Vergangenheit erzeugte beim Aktivieren alle Rechnungen seit dann. Eine
 * pausierte Vorlage hat in Lexware Office keinen Termin (startDate und nextExecutionDate null laut Doku); dann zählt
 * die letzte Ausführung weiter, ohne sie bleibt nur heute.
 */
function scheduleOf(settings: Settings, recurrence: Recurrence, today: string, hints: string[]) {
  const start = lexDate(settings.startDate);
  const next = lexDate(settings.nextExecutionDate);
  const base = next ?? lexDate(settings.lastExecutionDate) ?? today;
  // Beginnt die Serie am 31. und fällt der Termin auf einen kürzeren Monat, bleibt der 31. der Ankertag
  const anchorDay = start && isMonthEnd(base) && dayOf(start) > dayOf(base) ? dayOf(start) : dayOf(base);
  const nextDate = terminAbStichtag({ nextDate: base, recurrence, anchorDay }, today);
  if (!next) hints.push("In Lexware Office pausiert und ohne nächsten Termin. „Nächste Rechnung am“ setzen.");
  else if (nextDate !== next)
    hints.push(`Nächster Termin in Lexware Office ${germanDate(next)}; „Nächste Rechnung am“ ist der erste Termin ab heute. Prüfen, ob schon abgerechnet ist.`);
  return { nextDate, anchorDay };
}

/** Was Haben nicht oder anders übernimmt und deshalb vor dem Aktivieren zu prüfen ist */
function settingHints(raw: LexRecurringTemplate, settings: Settings, endDate: string | null): string[] {
  const hints: string[] = [];
  // Die Doku nennt endDate „the end date of the first recurring invoice“
  if (endDate) hints.push(`Enddatum ${germanDate(endDate)} aus Lexware Office übernommen. Prüfen.`);
  if (settings.finalize)
    hints.push("Lexware Office schreibt diese Rechnungen fest und verschickt sie per E-Mail. In Haben entstehen Entwürfe, bis du es umstellst.");
  const shipping = text(settings.shippingType);
  if (shipping && shipping !== "none")
    hints.push("Lexware Office berechnet Leistungsdatum oder Leistungszeitraum je Rechnung. Bitte den Leistungszeitraum setzen.");
  const skonto = raw.paymentConditions?.paymentDiscountConditions;
  if (skonto?.discountPercentage) hints.push(`Skonto ${decimal(skonto.discountPercentage)} % in ${skonto.discountRange ?? 0} Tagen ist nicht übernommen.`);
  const language = text(raw.language);
  if (language && language !== "de") hints.push(`Sprache in Lexware Office „${language}“. In Haben bestimmt sie der Kontakt.`);
  if (settings.lastExecutionFailed) hints.push("Die letzte Ausführung in Lexware Office ist fehlgeschlagen. Prüfen, ob eine Rechnung fehlt.");
  return hints;
}

/** ok: false nennt den Grund, warum Haben die Vorlage nicht abbilden kann */
export function mapLexRecurring(raw: LexRecurringTemplate, { units, smallBusiness, today }: LexRecurringOptions): LexRecurringMapped {
  const settings = raw.recurringTemplateSettings ?? {};
  const currency = text(raw.totalPrice?.currency).toUpperCase() || "EUR";
  if (currency !== "EUR") return { ok: false, reason: `Währung ${currency}: Haben erzeugt wiederkehrende Rechnungen nur in Euro.` };
  const interval = text(settings.executionInterval);
  const recurrence = INTERVALS.get(interval);
  if (!recurrence) return { ok: false, reason: `Intervall „${interval}“ ist unbekannt. Bitte von Hand anlegen.` };
  if (raw.totalPrice?.totalDiscountAbsolute || raw.totalPrice?.totalDiscountPercentage)
    return { ok: false, reason: "Rabatt auf die Rechnung: wiederkehrende Rechnungen in Haben kennen keine Rabatte." };
  const hints: string[] = [];
  const tax = taxTreatmentOf(raw, smallBusiness, hints);
  if ("reason" in tax) return { ok: false, reason: tax.reason };
  const positions = linesOf(raw, tax.treatment, units, hints);
  if (typeof positions === "string") return { ok: false, reason: positions };

  const schedule = scheduleOf(settings, recurrence, today, hints);
  const endDate = lexDate(settings.endDate);
  hints.push(...settingHints(raw, settings, endDate));
  const term = raw.paymentConditions?.paymentTermDuration ?? null;
  const termFits = term !== null && Number.isInteger(term) && term >= 0 && term <= PAYMENT_TERM_MAX;
  if (term !== null && !termFits) hints.push(`Zahlungsziel ${decimal(term)} Tage kennt Haben nicht; es gilt das der Firma.`);
  return {
    ok: true,
    contactLexofficeId: text(raw.address?.contactId) || null,
    paymentTermDays: termFits ? term : null,
    hints,
    template: {
      name: clip(text(raw.title) || "Serienvorlage aus Lexware Office", 200, hints, "Bezeichnung"),
      intro: clip([text(raw.introduction), ...positions.intro].filter(Boolean).join("\n\n"), 2000, hints, "Einleitung"),
      note: clip(text(raw.remark), 2000, hints, "Schlusstext"),
      taxTreatment: tax.treatment,
      priceMode: raw.taxConditions?.taxType === "gross" ? "brutto" : "netto",
      lines: positions.lines,
      recurrence,
      ...schedule,
      endDate,
      servicePeriod: "keiner",
    },
  };
}
