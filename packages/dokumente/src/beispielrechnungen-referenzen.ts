// Beispielrechnungen mit Referenzen (BT-11 bis BT-19, #389 und #688); Teil von BEISPIELRECHNUNGEN
import { UNTERLAGEN_ZWEI } from "./beispielrechnungen-unterlagen.ts";
import { sampleDocument } from "./samples.ts";
import type { InvoiceDocument, OrderReferences } from "./types.ts";

const orderReferences: OrderReferences = { buyerOrder: "4500012345", sellerOrder: "AN-2026-007", despatchAdvice: "LS-0815" };

/** Alle Referenzen zugleich, das Abrechnungsobjekt als Zählpunkt (UNTDID 1153, AVE) */
export const ALLE_REFERENZEN: OrderReferences = {
  ...orderReferences,
  project: "PRJ-77",
  contract: "RV-2026-03",
  receivingAdvice: "WE-5501",
  tender: "2026/S 114-Los 2",
  invoicedObject: "DE0001234567",
  invoicedObjectScheme: "AVE",
  buyerAccounting: "KST 4711",
};

export const REFERENZEN: Record<string, InvoiceDocument> = Object.fromEntries(
  (["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const).flatMap((format) => [
    // BT-16 mit Lieferdatum und ohne
    [`referenzen-${format}`, { ...sampleDocument({ format }), references: orderReferences }],
    [`referenzen-lieferdatum-${format}`, { ...sampleDocument({ format }), serviceFrom: "2026-09-30", serviceTo: "2026-09-30", references: orderReferences }],
    // Ohne Bestellnummer: im UBL „NA“ in cac:OrderReference/cbc:ID, im CII kein BT-13
    [`referenzen-ohne-bestellung-${format}`, { ...sampleDocument({ format }), references: { sellerOrder: "AN-2026-007" } }],
    [`referenzen-storno-${format}`, { ...sampleDocument({ kind: "storno", format }), references: orderReferences }],
    [`referenzen-alle-${format}`, { ...sampleDocument({ format }), references: ALLE_REFERENZEN }],
    [`referenzen-alle-storno-${format}`, { ...sampleDocument({ kind: "storno", format }), references: ALLE_REFERENZEN }],
    // Unterlagen (BG-24) teilen sich das Element mit Ausschreibung und Abrechnungsobjekt
    [`referenzen-alle-unterlagen-${format}`, { ...sampleDocument({ format }), references: ALLE_REFERENZEN, supportingDocuments: UNTERLAGEN_ZWEI }],
    [`referenzen-objekt-ohne-schema-${format}`, { ...sampleDocument({ format }), references: { invoicedObject: "MIETE-7" } }],
  ]),
);
