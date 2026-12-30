import { lexDate, type LexOrderDocumentType } from "@haben/import";

/*
 * Ist ein archiviertes Auftragsdokument aus Lexware Office noch dasselbe wie heute? Davon hängt ab, ob ein fehlendes PDF
 * nachgeholt wird (#1911): legacy_order_files nimmt nur neue Zeilen an, ein PDF zum falschen Stand bliebe für immer.
 *
 * Kommen beide Stände über denselben Weg, zählt jede Änderung außer Status, Version und dergleichen. Wechselt der Weg
 * zwischen Public API und Sicherung aus der Web-Oberfläche, zählen nur die Angaben, die beide nennen: Die Sicherung kennt
 * weder die Gültigkeit eines Angebots noch Lieferbedingungen, und ihre Form ist an keinem echten Konto geprüft.
 */

export type OrderVia = "api" | "web";

/**
 * Ändert sich, ohne dass das PDF ein anderes wird: Status, Version, Änderungszeit, Archiv-Kennzeichen, Dateien, verknüpfte
 * Belege sowie die eingebettete Rohantwort `web` der Sicherung (sie trägt `files` und `list.billingStatus` mit).
 */
const VOLATILE = new Set(["voucherStatus", "updatedDate", "version", "archived", "files", "relatedVouchers", "importedVia", "web"]);

const TEXTS = ["voucherNumber", "title", "introduction", "remark"] as const;
const ADDRESS = ["name", "supplement", "street", "zip", "city", "countryCode", "contactPerson"] as const;
const ITEM = ["type", "name", "description", "quantity", "unitName", "discountPercentage", "lineItemAmount"] as const;
const PRICE = ["netAmount", "grossAmount", "taxRatePercentage"] as const;
const TOTAL = ["totalNetAmount", "totalGrossAmount", "totalTaxAmount"] as const;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const pick = (value: unknown, keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, record(value)[key]]));

/**
 * Feste Form für den Vergleich: Schlüssel sortiert (jsonb gibt sie anders zurück als die Quelle), fehlende, leere und
 * null-Angaben gleich. Mit `zero` zählen auch 0 und false als fehlend: Die Sicherung schreibt einen Rabatt von 0 aus, die
 * Public API lässt ihn weg.
 */
function canonical(value: unknown, zero: boolean): unknown {
  if (Array.isArray(value)) return value.map((entry) => canonical(entry, zero) ?? null);
  if (value && typeof value === "object") {
    const entries = Object.keys(value)
      .sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key], zero)] as const)
      .filter(([, entry]) => entry !== undefined);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }
  if (value === null || value === "" || (zero && (value === 0 || value === false))) return undefined;
  return value;
}

/** Was beide Wege nennen und auf dem PDF steht; ein Lieferschein trägt keine Preise */
function common(type: LexOrderDocumentType, raw: Record<string, unknown>): Record<string, unknown> {
  const prices = type !== "deliverynote";
  const items = Array.isArray(raw.lineItems) ? raw.lineItems : [];
  return {
    ...pick(raw, TEXTS),
    voucherDate: typeof raw.voucherDate === "string" ? (lexDate(raw.voucherDate) ?? raw.voucherDate) : raw.voucherDate,
    address: pick(raw.address, ADDRESS),
    lineItems: items.map((item) => ({
      ...pick(item, prices ? ITEM : ITEM.filter((key) => key !== "lineItemAmount")),
      unitPrice: prices ? pick(record(item).unitPrice, PRICE) : undefined,
    })),
    totalPrice: prices ? pick(raw.totalPrice, TOTAL) : undefined,
  };
}

const stable = (raw: Record<string, unknown>) => Object.fromEntries(Object.entries(raw).filter(([key]) => !VOLATILE.has(key)));

export function sameOrderDocument(
  type: LexOrderDocumentType,
  archived: { raw: Record<string, unknown>; via: OrderVia | null },
  current: { raw: Record<string, unknown>; via: OrderVia },
): boolean {
  const sameWay = archived.via === current.via;
  const form = (raw: Record<string, unknown>) => JSON.stringify(canonical(sameWay ? stable(raw) : common(type, raw), !sameWay) ?? null);
  return form(archived.raw) === form(current.raw);
}
