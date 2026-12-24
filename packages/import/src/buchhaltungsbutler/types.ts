import type { DatevBooking, DatevStack } from "../datev.ts";
import type { LegacyVoucher } from "../lexoffice/map.ts";

export type BuchhaltungsbutlerRow = Record<string, string>;

export interface BuchhaltungsbutlerInfo {
  bookingId: string;
  url: string;
  /** GUID aus „Beleglink“ (`BEDI "<guid>"`), klein geschrieben; leer ohne Verweis auf den DATEV-Belegtransfer */
  guid: string;
  contactName: string;
  invoiceNumber: string;
  grossText: string;
  taxRateText: string;
  documentDate: string;
  raw: Record<string, string>;
}

export interface BuchhaltungsbutlerJoinedRow {
  bb: BuchhaltungsbutlerRow;
  datev: DatevBooking;
  info: BuchhaltungsbutlerInfo;
  debitAccount: string;
  creditAccount: string;
}

export interface BuchhaltungsbutlerFile {
  filename: string;
  bytes: Uint8Array;
  role: "pdf" | "xml";
}

export interface BuchhaltungsbutlerVoucher {
  voucher: LegacyVoucher;
  bookingId: string;
  files: BuchhaltungsbutlerFile[];
  raw: Record<string, unknown>;
  /** Weder Einnahme noch Ausgabe (Geldtransit, Privat, Zahlung auf ein Personenkonto) */
  neutral: boolean;
}

/** Zahlen eines Wirtschaftsjahres im Export */
export interface BuchhaltungsbutlerJahr {
  year: number;
  dateFrom: string | null;
  dateTo: string | null;
  bookings: number;
  vouchers: number;
  files: number;
  withoutReceipt: number;
}

export interface BuchhaltungsbutlerPreview {
  /** Erstes Jahr; alle stehen in `jahre` */
  year: number;
  jahre: BuchhaltungsbutlerJahr[];
  dateFrom: string | null;
  dateTo: string | null;
  bookings: number;
  vouchers: BuchhaltungsbutlerVoucher[];
  files: number;
  withoutReceipt: number;
  multipleFiles: number;
  /** Der Export enthält weder Ordner „Belege“ noch Belege.zip */
  ohneBelege: boolean;
  warnings: string[];
}

export interface BuchhaltungsbutlerExport {
  stack: DatevStack;
  rows: BuchhaltungsbutlerJoinedRow[];
  files: Map<string, BuchhaltungsbutlerFile[]>;
}

export class BuchhaltungsbutlerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BuchhaltungsbutlerError";
  }
}
