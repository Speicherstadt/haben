import type { ColumnMapping } from "../csv-import/mapping.ts";
import { type AmountFormat, BANK_CSV_FIELDS, type BankCsvField, type BankCsvMapping } from "./felder.ts";
import { sameHeader } from "./lesen.ts";

/**
 * Zuordnungen für Kopfzeilen, die Haben kennt, ohne einen eigenen Parser zu haben. Sie gelten nur bei genau dieser
 * Kopfzeile (`sameHeader` nach `headerOf`), damit keine fremde Datei sie trifft; sonst gelten die Spaltennamen.
 */
interface HeaderTemplate {
  header: readonly string[];
  /** Feld → Spaltenname; fehlende Felder bleiben leer */
  columns: Partial<Record<BankCsvField, string>>;
  extraPurpose?: readonly string[];
  amountFormat: AmountFormat;
}

/** Felder 2 bis 14; in der Datei stehen 1–4, 5–10 und 11–14 an verschiedenen Stellen, maßgeblich ist die Nummer */
const DATEV_ZWECK = Array.from({ length: 13 }, (_, i) => `Verwendungszweck ${i + 2}`);

const TEMPLATES: readonly HeaderTemplate[] = [
  // ING Business, Umsatzübersicht „für DATEV“ (#2442, test-fixtures/ing-business/datev.csv). „Umsatz“ trägt das
  // Vorzeichen; Fremdwährung steht in „Ursprungsbetrag“ und bleibt ungelesen. Die Gegenseite bleibt leer: Bei der
  // Abbuchung der Fixture steht in „Auftraggebername 1“ mit der BIC des Kontoinhabers wohl die eigene Seite, ein
  // Eingang zum Vergleich fehlt.
  {
    header: [
      "BIC des Kontoinhabers",
      "IBAN des Kontoinhabers",
      "Auszugsnummer",
      "Auszugsdatum",
      "Valuta",
      "Buchungsdatum",
      "Umsatz",
      "Auftraggebername 1",
      "Auftraggebername 2",
      "BIC des Auftraggebers",
      "IBAN des Auftraggebers",
      "Verwendungszweck 1",
      "Verwendungszweck 2",
      "Verwendungszweck 3",
      "Verwendungszweck 4",
      "Geschäftsvorgangscode",
      "Währung",
      "Buchungstext",
      "Verwendungszweck 5",
      "Verwendungszweck 6",
      "Verwendungszweck 7",
      "Verwendungszweck 8",
      "Verwendungszweck 9",
      "Verwendungszweck 10",
      "Ursprungsbetrag",
      "Währung Ursprungsbetrag",
      "Äquivalenzbetrag",
      "Währung Äquivalenzbetrag",
      "Gebühr",
      "Währung Gebühr",
      "Verwendungszweck 11",
      "Verwendungszweck 12",
      "Verwendungszweck 13",
      "Verwendungszweck 14",
    ],
    columns: {
      bookingDate: "Buchungsdatum",
      valueDate: "Valuta",
      amount: "Umsatz",
      currency: "Währung",
      purpose: "Verwendungszweck 1",
      type: "Buchungstext",
    },
    extraPurpose: DATEV_ZWECK,
    amountFormat: "de",
  },
  // ING Business, Umsatzübersicht „für sevDesk/Lexware“ (#2442, test-fixtures/ing-business/lexware.csv). Die
  // Gegenseite steht je nach Richtung in „Auftraggeber/Zahlungsempfänger“ oder „Empfänger/Zahlungspflichtiger“, eine
  // IBAN fehlt: Die Gegenseite bleibt deshalb leer, die Doku empfiehlt den DATEV-Export.
  {
    header: [
      "Buchungstag",
      "Valuta",
      "Auftraggeber/Zahlungsempfänger",
      "Empfänger/Zahlungspflichtiger",
      "Vorgang/Verwendungszweck",
      "Betrag",
      "Zusatzinfo (optional)",
    ],
    columns: {
      bookingDate: "Buchungstag",
      valueDate: "Valuta",
      amount: "Betrag",
      purpose: "Vorgang/Verwendungszweck",
    },
    amountFormat: "de",
  },
];

/** Zuordnung aus der Vorlage für genau diese Kopfzeile, sonst null */
export function templateMapping(header: string[]): BankCsvMapping | null {
  const template = TEMPLATES.find((t) => sameHeader(t.header, header));
  if (!template) return null;
  const column = (name: string | undefined) => (name === undefined ? null : header.indexOf(name));
  const columns: ColumnMapping = Object.fromEntries(BANK_CSV_FIELDS.map((f) => [f.key, column(template.columns[f.key])]));
  const extraPurposeColumns = (template.extraPurpose ?? []).map((name) => header.indexOf(name));
  return { header, columns, amountFormat: template.amountFormat, ...(extraPurposeColumns.length > 0 ? { extraPurposeColumns } : {}) };
}
