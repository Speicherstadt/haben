import { isC24Header, parseC24 } from "./c24.ts";
import { isCamt053, parseCamt053 } from "./camt.ts";
import { parseCsv, splitCsv } from "./csv.ts";
import { decodeText } from "./decode.ts";
import { isCommerzbankHeader, parseCommerzbank } from "./commerzbank.ts";
import { isConsorsbankHeader, parseConsorsbank } from "./consorsbank.ts";
import { isClosingBalanceRow, isDeutscheBankGroupAltHeader, isDeutscheBankGroupHeader, parseDeutscheBankGroup } from "./deutsche-bank-group.ts";
import { isDkbAltHeader, isDkbHeader, parseDkb, parseDkbAlt } from "./dkb.ts";
import { isAmazonSettlementHeader, type KursSuche, parseAmazonSettlement } from "./amazon.ts";
import { isEbayHeader, parseEbay } from "./ebay.ts";
import { isEasybankXlsx, parseEasybankXlsx } from "./easybank.ts";
import { StatementParseError } from "./errors.ts";
import { isEtsyHeader, parseEtsy } from "./etsy.ts";
import { isIngHeader, parseIng } from "./ing.ts";
import { isBwBankHeader, parseBwBank } from "./bw-bank.ts";
import { isN26Header, parseN26 } from "./n26.ts";
import { isVolksbankHeader, parseVolksbank } from "./volksbank.ts";
import { isSwanHeader, parseSwan } from "./swan.ts";
import { isPayPalHeader, isShopifyHeader, isStripeHeader, parsePayPal, parseShopify, parseStripe } from "./psp.ts";
import { type Columns, findHeaderRow } from "./table.ts";
import { truncationOf } from "./truncation.ts";
import { normalizeHeader } from "./text.ts";
import type { ParsedStatement, StatementFormat } from "./types.ts";

// accountable-xlsx steht nicht in der Liste: diese Umsaetze kommen mit dem Export, nie als Datei
type CsvFormat = Exclude<
  StatementFormat,
  | "camt053"
  // Excel statt Text, vor detect() erkannt
  | "easybank-xlsx"
  | "enablebanking"
  | "fints"
  | "vivid"
  | "googleplay-earnings"
  | "appstore-finance"
  | "store-payout"
  | "accountable-xlsx"
  | "csv-zuordnung"
  // Lieferungen über den REST-Import (importvertrag/auszug.ts), nie als Datei
  | "importvertrag"
  | "importvertrag-psp"
>;

type Detected =
  | { format: "camt053"; text: string }
  | {
      format: CsvFormat;
      rows: string[][];
      headerRow: number;
      /** Warum die letzte Zeile abgebrochen ist */
      truncated: string | null;
    };

interface CsvLayout {
  format: CsvFormat;
  isHeader: (columns: Columns) => boolean;
  /** So viele Spalten haben die Umsätze weniger als die Kopfzeile */
  missingColumns?: number;
  /** Zeile unter den Umsätzen, die weniger Spalten haben darf */
  isFooter?: (row: string[]) => boolean;
}

/** Bekannte Kopfzeilen je Trennzeichen; die Reihenfolge entscheidet, wenn mehrere passen. */
const CSV_LAYOUTS: { delimiter: string; layouts: CsvLayout[] }[] = [
  // Der Settlement-Report von Amazon ist Tab-getrennt; sein Betrag enthält bei deutscher Schreibweise ein Komma,
  // deshalb vor der Komma-Zerlegung prüfen.
  { delimiter: "\t", layouts: [{ format: "amazon-settlement", isHeader: isAmazonSettlementHeader }] },
  {
    delimiter: ";",
    layouts: [
      { format: "dkb-csv", isHeader: isDkbHeader },
      { format: "dkb-csv-alt", isHeader: isDkbAltHeader },
      { format: "commerzbank-csv", isHeader: isCommerzbankHeader },
      { format: "bw-bank-csv", isHeader: isBwBankHeader },
      { format: "ing-csv", isHeader: isIngHeader },
      { format: "deutsche-bank-group-csv", isHeader: isDeutscheBankGroupHeader, isFooter: isClosingBalanceRow },
      { format: "deutsche-bank-group-csv", isHeader: isDeutscheBankGroupAltHeader, isFooter: isClosingBalanceRow },
      { format: "consorsbank-csv", isHeader: isConsorsbankHeader },
      { format: "volksbank-csv", isHeader: isVolksbankHeader },
      { format: "ebay-csv", isHeader: isEbayHeader },
    ],
  },
  {
    delimiter: ",",
    layouts: [
      { format: "c24-csv", isHeader: isC24Header, missingColumns: 1 },
      // Swan vor N26: dessen Kopfblock traegt Datum/Name/Verwendungszweck, die N26-Erkennung
      // wuerde an einer solchen Datei nicht greifen, aber die Reihenfolge soll eindeutig sein.
      { format: "swan-csv", isHeader: isSwanHeader },
      { format: "n26-csv", isHeader: isN26Header },
      // Vor PayPal: dessen englische Kopfzeile (gross, fee, net, transactionid) passt dem Präfix nach auch auf eBay
      { format: "ebay-csv", isHeader: isEbayHeader },
      { format: "paypal-csv", isHeader: isPayPalHeader },
      { format: "stripe-csv", isHeader: isStripeHeader },
      { format: "shopify-payments-csv", isHeader: isShopifyHeader },
      { format: "etsy-csv", isHeader: isEtsyHeader },
    ],
  },
];

function readCsv(text: string, delimiter: string, headerRow: number, layout: CsvLayout): Detected {
  const { rows, end } = splitCsv(text, delimiter);
  const header = rows[headerRow]!;
  const width = header.length - (layout.missingColumns ?? 0);
  const currencyColumn = /^(währung|currency)/.test(normalizeHeader(header[width - 1] ?? "")) ? width - 1 : undefined;
  const truncation = layout.isFooter?.(rows.at(-1)!) ? null : truncationOf(rows.slice(headerRow + 1), { width, currencyColumn }, end);
  // Unsicher ist hier nur eine leere Währung in der einzigen Zeile; diese Banken nennen immer eine
  const truncated = truncation && ("cut" in truncation ? truncation.cut : "die Währung fehlt");
  return { format: layout.format, rows, headerRow, truncated };
}

function detect(text: string, label: string): Detected {
  const trimmed = text.trimStart();
  if (trimmed.startsWith("<")) {
    if (isCamt053(trimmed)) return { format: "camt053", text: trimmed };
    if (/BkToCstmrAcctRpt|BkToCstmrDbtCdtNtfctn/.test(trimmed)) {
      throw new StatementParseError(`${label} ist ein CAMT.052- oder CAMT.054-Bericht. Unterstützt wird nur der Tagesauszug CAMT.053.`);
    }
    throw new StatementParseError(`${label} ist eine XML-Datei, aber kein CAMT.053-Kontoauszug.`);
  }

  // Erkennung an den ersten 40 Zeilen (weiter sucht findHeaderRow nicht), dann einmal komplett parsen
  const head = text.split("\n", 40).join("\n");
  for (const { delimiter, layouts } of CSV_LAYOUTS) {
    const headRows = parseCsv(head, delimiter);
    for (const layout of layouts) {
      const headerRow = findHeaderRow(headRows, layout.isHeader);
      if (headerRow >= 0) return readCsv(text, delimiter, headerRow, layout);
    }
  }

  throw new StatementParseError(
    `${label} wurde nicht erkannt. Unterstützt werden CSV-Exporte von DKB, Commerzbank, BW-Bank, Deutscher Bank, Norisbank, Postbank, ING, C24, Consorsbank, Volks- und Raiffeisenbanken, N26 und Swan, CAMT.053 (XML), die Excel-Datei der easybank-Kreditkarte sowie die Exporte von PayPal, Stripe, Shopify Payments, der Transaktionsbericht von eBay, die Abrechnung von Amazon und die Monatsabrechnung von Etsy.`,
  );
}

/** xlsx-Dateien sind ZIP-Archive und beginnen mit „PK“ und den Bytes 3 und 4 */
const istZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

/**
 * Liest einen Kontoauszug. Bank und Format werden am Inhalt erkannt, nicht am Dateinamen;
 * der Dateiname dient nur der Fehlermeldung.
 */
export function parseStatement(bytes: Uint8Array, filename?: string, options: { rateFor?: KursSuche } = {}): ParsedStatement {
  const label = filename ? `„${filename}“` : "Die Datei";
  if (istZip(bytes)) return parseEasybankXlsx(bytes);
  const text = decodeText(bytes).replace(/^\uFEFF/, "");
  if (text.trim() === "") throw new StatementParseError(`${label} ist leer.`);
  if (text.includes("\u0000")) throw new StatementParseError(`${label} ist keine Text- oder XML-Datei.`);

  const detected = detect(text, label);
  if (detected.format !== "camt053" && detected.truncated !== null) {
    throw new StatementParseError(
      `Die Datei bricht in Zeile ${detected.rows.length} ab (${detected.truncated}). Vermutlich wurde sie nicht vollständig heruntergeladen. Haben hat nichts übernommen; lade sie neu herunter und importiere sie dann.`,
    );
  }
  switch (detected.format) {
    case "camt053":
      return parseCamt053(detected.text);
    case "dkb-csv":
      return parseDkb(detected.rows, detected.headerRow);
    case "dkb-csv-alt":
      return parseDkbAlt(detected.rows, detected.headerRow);
    case "n26-csv":
      return parseN26(detected.rows, detected.headerRow);
    case "swan-csv":
      return parseSwan(detected.rows, detected.headerRow);
    case "commerzbank-csv":
      return parseCommerzbank(detected.rows, detected.headerRow);
    case "bw-bank-csv":
      return parseBwBank(detected.rows, detected.headerRow);
    case "ing-csv":
      return parseIng(detected.rows, detected.headerRow);
    case "c24-csv":
      return parseC24(detected.rows, detected.headerRow);
    case "deutsche-bank-group-csv":
      return parseDeutscheBankGroup(detected.rows, detected.headerRow);
    case "consorsbank-csv":
      return parseConsorsbank(detected.rows, detected.headerRow);
    case "volksbank-csv":
      return parseVolksbank(detected.rows, detected.headerRow);
    case "paypal-csv":
      return parsePayPal(detected.rows, detected.headerRow);
    case "stripe-csv":
      return parseStripe(detected.rows, detected.headerRow);
    case "shopify-payments-csv":
      return parseShopify(detected.rows, detected.headerRow);
    case "ebay-csv":
      return parseEbay(detected.rows, detected.headerRow);
    case "amazon-settlement":
      return parseAmazonSettlement(detected.rows, detected.headerRow, options);
    case "etsy-csv":
      return parseEtsy(detected.rows, detected.headerRow);
    // Der Abruf der Transaction Search von PayPal kommt über die API (paypal/statement.ts), nicht als Datei
    case "paypal-api":
      throw new StatementParseError("Der Abruf von PayPal kommt über die API, nicht als Datei.");
    // Der Zahlungsverlauf von Etsy Payments kommt über die API (etsy-ledger.ts), nicht als Datei
    case "etsy-ledger":
      throw new StatementParseError("Der Etsy-Zahlungsverlauf kommt über die API, nicht als Datei.");
    // Der Abruf der Balance Transactions von Stripe kommt über die API (stripe/statement.ts), nicht als Datei
    case "ebay-api":
    case "stripe-api":
      throw new StatementParseError("Der Abruf von Stripe kommt über die API, nicht als Datei.");
  }
}

/** Nur das Format bestimmen, ohne die Umsätze zu lesen. */
export function detectStatementFormat(bytes: Uint8Array): StatementFormat | null {
  if (istZip(bytes)) return isEasybankXlsx(bytes) ? "easybank-xlsx" : null;
  try {
    return detect(decodeText(bytes).replace(/^\uFEFF/, ""), "Die Datei").format;
  } catch {
    return null;
  }
}
