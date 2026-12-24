import { reportInternalError, UserError, userMessage } from "../../errors.ts";
import type { LegacyVoucher } from "@haben/import";
import { sniff } from "../../storage.ts";

export class LexofficeError extends UserError {}
export function progressMessage(error: unknown): string {
  const message = userMessage(error);
  return message ?? reportInternalError("Lexoffice-Abruf", error);
}
export function fallbackName(voucher: Pick<LegacyVoucher, "number" | "lexofficeId">, role: "pdf" | "xml" | "anhang", bytes: Uint8Array): string {
  const base = (voucher.number || voucher.lexofficeId).replace(/[^\w.-]+/g, "_");
  const kind = sniff(bytes)?.kind;
  const extension = role === "xml" ? "xml" : kind === "jpeg" ? "jpg" : (kind ?? "pdf");
  return `${base}.${extension}`;
}

const HALF_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/**
 * Derselbe Wert ohne Zeichen, die Postgres in text und jsonb ablehnt: Nullbytes entfernt, ein halbes Surrogatpaar als
 * U+FFFD. Ein einziges in einem Text der Quelle oder in einem offenen Punkt ließe den Lauf sonst auf „läuft“ stehen.
 */
export function storable<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, text: unknown) => (typeof text === "string" ? text.replaceAll("\u0000", "").replace(HALF_SURROGATE, "\ufffd") : text)),
  ) as T;
}
