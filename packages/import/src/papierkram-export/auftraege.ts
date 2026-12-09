import type { Cents } from "@haben/core";
import { parseDotAmount, parseGermanAmount } from "../text.ts";
import type { AngebotCsvRow, LieferscheinCsvRow, MahnungCsvRow } from "./csv.ts";
import type { PapierkramExportDunning, PapierkramExportFile, PapierkramExportOrder } from "./types.ts";

const ID_PREFIX = "papierkram-export/";

/** Betrag aus der Mahnung: Papierkram liefert oft Punkt-Dezimal (`258.4`), sonst deutsch */
export function dunningAmountOf(value: string): Cents | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return parseGermanAmount(trimmed) ?? parseDotAmount(trimmed);
}

export function mapAngebot(row: AngebotCsvRow, files: PapierkramExportFile[]): PapierkramExportOrder | null {
  if (!row.number) return null;
  return {
    kind: "AN",
    externalId: `${ID_PREFIX}offer/${row.number}`,
    number: row.number,
    date: row.date,
    status: row.status || "unbekannt",
    contactName: row.customer,
    contactNumber: row.customerNumber,
    subject: row.subject,
    net: row.net,
    tax: row.tax,
    gross: row.gross,
    files,
    raw: row.raw,
  };
}

export function mapLieferschein(row: LieferscheinCsvRow, files: PapierkramExportFile[]): PapierkramExportOrder | null {
  if (!row.number) return null;
  return {
    kind: "LI",
    externalId: `${ID_PREFIX}delivery/${row.number}`,
    number: row.number,
    date: row.date,
    status: row.status || "unbekannt",
    contactName: row.customer,
    contactNumber: row.customerNumber,
    subject: row.subject,
    net: null,
    tax: null,
    gross: null,
    files,
    raw: row.raw,
  };
}

export function mapMahnung(row: MahnungCsvRow, files: PapierkramExportFile[]): PapierkramExportDunning | null {
  if (!row.number) return null;
  const levelRaw = row.level.trim();
  const level = levelRaw && /^\d+$/.test(levelRaw) ? Number(levelRaw) : null;
  return {
    externalId: `${ID_PREFIX}dunning/${row.number}`,
    number: row.number,
    date: row.date,
    dueDate: row.dueDate,
    sentDate: row.sentDate,
    status: row.status || "unbekannt",
    level,
    contactName: row.customer,
    contactNumber: row.customerNumber,
    invoiceExternalId: row.invoiceNumber ? `${ID_PREFIX}invoice/${row.invoiceNumber}` : null,
    total: dunningAmountOf(row.invoiceAmount),
    files,
    raw: row.raw,
  };
}
