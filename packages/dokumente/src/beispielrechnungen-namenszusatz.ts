// Namenszusatz der eigenen Firma (#1361); Teil von BEISPIELRECHNUNGEN
import { sampleDocument, sampleSeller } from "./samples.ts";
import type { InvoiceDocument } from "./types.ts";

/** Fantasiename mit dem Inhaber als Zusatz: beide zusammen sind BT-27 */
const mitInhaber = { ...sampleSeller, name: "Lindenwerk Design", namenszusatz: "Inh. Erika Mustermann" };

export const NAMENSZUSAETZE: Record<string, InvoiceDocument> = Object.fromEntries(
  (["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const).map((format) => [`namenszusatz-${format}`, { ...sampleDocument({ format }), seller: mitInhaber }]),
);
