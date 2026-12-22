import { PRIVATENTNAHME, taxOf, type ExpenseCategory } from "@haben/core";
import type { DocumentInput } from "./beleg-schema.ts";
import type { Document, DocumentAmount } from "./documents.ts";
import type { Belegposition } from "./positionen.ts";

/*
 * Der gespeicherte Stand eines offenen Belegs als Eingabe, wie das Formular sie unverändert schickte (REST-API, #439):
 * Ein PATCH ändert nur die genannten Felder und speichert den Rest über updateDocumentIn so, wie er steht. Nur für Belege
 * in Euro ohne Abrechnung über einen Zeitraum (#3005) und ohne Bestätigung § 24; die API lehnt die anderen vorher ab.
 * Gesamt laut Beleg und Abrechnung fehlen in der Eingabe: Ohne Feld behält updateDocumentIn den gespeicherten Wert.
 */

/**
 * Rundungscent je betrieblicher Position (positionInputSchema): gespeicherte Steuer minus die einzeln gerundete. Mit ihm
 * verteilt steuerDerBelegpositionen die Steuer eines Satzes wieder genau wie gespeichert; eine Position mit Privatanteil
 * rechnet dabei mit dem Brutto samt Anteil. Weicht eine Position eines Satzes um mehr als einen Cent ab (Steuer laut
 * Rechnung), bekommt keine des Satzes einen; dann verteilt Haben die Steuer neu, und die API merkt die Änderung.
 */
function rundungscentJePosition(positionen: readonly Belegposition[]): Map<number, number> {
  const anteilVon = new Map(positionen.flatMap((p, i) => (p.parentId == null ? [] : [[p.parentId, i] as const])));
  const betrieblich = positionen.flatMap((p, i) => {
    if (p.parentId != null || p.category === PRIVATENTNAHME) return [];
    const platz = anteilVon.get(i + 1);
    const anteil = platz === undefined ? null : positionen[platz]!;
    const tax = p.tax + (anteil?.tax ?? 0);
    return [{ i, taxRate: p.taxRate, cent: tax - taxOf(p.net + (anteil?.net ?? 0), p.taxRate) }];
  });
  const cents = new Map<number, number>();
  for (const satz of new Set(betrieblich.map((p) => p.taxRate))) {
    const gruppe = betrieblich.filter((p) => p.taxRate === satz);
    if (gruppe.every((p) => Math.abs(p.cent) <= 1)) for (const p of gruppe) cents.set(p.i, p.cent);
  }
  return cents;
}

/** Felder der Eingabe, die der gespeicherte Stand nicht nennt: seit #1975 entfallen, nur Eingabe oder ohne Angabe behalten */
type OhneStand =
  | "category"
  | "ownAccountId"
  | "kost1Id"
  | "kost2Id"
  | "privateShare"
  | "splits"
  | "averageTaxRate"
  | "statedGross"
  | "abrechnung"
  | "lautBelegVerworfen";

/**
 * Eingabe für updateDocumentIn, die den gespeicherten Beleg unverändert ließe. `satisfies` verlangt jedes Feld der Eingabe:
 * Eines mit Vorgabewert, das hier fehlt, löschte sonst jeder PATCH still.
 */
export function eingabeAusStand(doc: Document, amounts: readonly DocumentAmount[], positionen: readonly Belegposition[]): DocumentInput {
  const rundung = rundungscentJePosition(positionen);
  return {
    supplierName: doc.supplierName,
    supplierUstId: doc.supplierUstId,
    supplierContactId: doc.supplierContactId,
    invoiceNumber: doc.invoiceNumber,
    documentDate: doc.documentDate,
    dueDate: doc.dueDate,
    serviceFrom: doc.serviceFrom,
    serviceTo: doc.serviceTo,
    payment: doc.payment,
    paidAt: doc.paidAt,
    note: doc.note,
    vorsteuerAnteil: doc.vorsteuerAnteil,
    erstattetBezahltes: doc.erstattetBezahltes,
    teilleistungen13b: doc.teilleistungen13b,
    averageTaxRateApplies: doc.averageTaxRateApplies,
    reverseCharge: doc.reverseCharge,
    asset: doc.asset,
    furtherAssets: doc.furtherAssets ?? [],
    currency: doc.currency,
    exchangeRate: null,
    exchangeRateDate: doc.exchangeRateDate,
    amounts: amounts.map(({ taxRate, net, tax, vorsteuerAnteil, originalNet, originalTax }) => ({
      taxRate,
      net,
      tax,
      vorsteuerAnteil,
      originalNet,
      originalTax,
    })),
    positions: positionen.map((p, i) => ({
      category: p.category as ExpenseCategory | null,
      ownAccountId: p.ownAccountId,
      kost1Id: p.kost1Id ?? null,
      kost2Id: p.kost2Id ?? null,
      taxRate: p.taxRate,
      net: p.net,
      // Eine Entnahme behält ihre Steuer, wie das Formular sie schickt; die übrigen verteilt Haben mit dem Rundungscent
      tax: p.category === PRIVATENTNAHME ? p.tax : null,
      description: p.description,
      parentId: p.parentId ?? null,
      allocation: p.allocation ?? null,
      assetNumber: p.assetNumber ?? null,
      ...(rundung.has(i) ? { rundungscent: rundung.get(i)! } : {}),
    })),
  } satisfies Record<Exclude<keyof DocumentInput, OhneStand>, unknown>;
}

/** Positionen und Beträge je Satz zum Vergleich vor und nach dem Speichern, ohne Kennungen */
export function kontierungsStand(amounts: readonly DocumentAmount[], positionen: readonly Belegposition[]): string {
  const satz = (a: DocumentAmount) => [a.taxRate, a.net, a.tax, a.vorsteuerAnteil, a.originalNet, a.originalTax];
  const saetze = [...amounts].sort((a, b) => b.taxRate - a.taxRate).map(satz);
  const zeilen = positionen.map((p) => [
    p.category,
    p.ownAccountId,
    p.kost1Id ?? null,
    p.kost2Id ?? null,
    p.taxRate,
    p.net,
    p.tax,
    p.originalNet ?? null,
    p.description,
    p.parentId ?? null,
    p.allocation ?? null,
    p.assetNumber ?? null,
  ]);
  return JSON.stringify({ saetze, zeilen });
}
