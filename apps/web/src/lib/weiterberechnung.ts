import { type Cents, formatEuro, formatQuantityWithUnit, lineAmount, type Millis, roundHalfAwayFromZero } from "@haben/core";

/* Was Beleg, Kontakt und Rechnung zu Weiterberechnungen zeigen (#1519) */

interface Shown {
  contactName: string;
  quantity: Millis;
  unit: string;
  description: string;
  costCents: Cents;
  unitPriceCents: Cents;
  invoiceId: string | null;
  invoiceNumber: string | null;
}

/** Verkaufspreis der ganzen Menge, netto, wie ihn die Rechnung rechnet */
export const rechargeAmount = (r: Pick<Shown, "quantity" | "unitPriceCents">): Cents => lineAmount(r.quantity, r.unitPriceCents);

export const rechargeAmounts = (recharges: readonly Pick<Shown, "quantity" | "unitPriceCents">[]): Cents =>
  recharges.reduce((sum, r) => sum + rechargeAmount(r), 0);

/** „5 Stk. Access Point“ */
export const rechargeTitle = (r: Pick<Shown, "quantity" | "unit" | "description">) => `${formatQuantityWithUnit(r.quantity, r.unit)} ${r.description}`;

/** Vorschlag für den Verkaufspreis je Einheit: der Kostenanteil, auf die Menge verteilt; null, solange eines von beiden fehlt */
export function suggestedUnitPrice(costCents: Cents | null, quantity: Millis | null): Cents | null {
  if (!costCents || !quantity) return null;
  return roundHalfAwayFromZero((costCents * 1000) / quantity);
}

/** Vom Aufwand des Belegs noch keinem Kunden zugeordnet */
export const freeCost = (cost: Cents, recharges: readonly Pick<Shown, "costCents">[]): Cents => cost - recharges.reduce((sum, r) => sum + r.costCents, 0);

/** Stand am Beleg. Abgerechnet ist, was auf einer Rechnung steht, auch im Entwurf; der Rest darf eigene Kosten bleiben und ist keine Warnung */
export function rechargeStand(cost: Cents, recharges: readonly Pick<Shown, "costCents" | "invoiceId">[]): string {
  const billed = recharges.reduce((sum, r) => sum + (r.invoiceId ? r.costCents : 0), 0);
  const open = recharges.reduce((sum, r) => sum + (r.invoiceId ? 0 : r.costCents), 0);
  if (billed >= cost) return "Vollständig weiterberechnet";
  const stand = `${formatEuro(billed)} von ${formatEuro(cost)} weiterberechnet`;
  return open > 0 ? `${stand}, weitere ${formatEuro(open)} noch nicht abgerechnet` : stand;
}

/** „Rechnung 2026-004“ oder „Rechnungsentwurf“, für Hinweise im Satz */
export const rechargeInvoiceName = (r: Pick<Shown, "invoiceNumber">) => (r.invoiceNumber ? `Rechnung ${r.invoiceNumber}` : "Rechnungsentwurf");

/** Was ein Storno des Belegs mit seinen Weiterberechnungen macht, für die Rückfrage; null, wenn es keine gibt */
export function rechargesOnCancellation(recharges: readonly Pick<Shown, "contactName" | "invoiceId" | "invoiceNumber">[]): string | null {
  if (recharges.length === 0) return null;
  const open = recharges.filter((r) => !r.invoiceId).length;
  const invoices = new Map(recharges.flatMap((r) => (r.invoiceId ? [[r.invoiceId, `${rechargeInvoiceName(r)} an ${r.contactName}`] as const] : [])));
  const lapses = open === 0 ? "" : open === 1 ? "Eine offene Weiterberechnung entfällt." : `${open} offene Weiterberechnungen entfallen.`;
  const stays =
    invoices.size === 0 ? "" : `Schon weiterberechnet: ${[...invoices.values()].join(", ")}. Daran ändert der Storno nichts; prüfe, ob das so noch stimmt.`;
  return [lapses, stays].filter(Boolean).join(" ");
}
