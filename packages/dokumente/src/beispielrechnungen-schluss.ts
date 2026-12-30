import { datumDeutsch } from "@haben/core";
import { sampleDocument } from "./samples.ts";
import type { InvoiceDocument, InvoiceFormat } from "./types.ts";

/** Zwei Bezugsrechnungen (BG-3) im Modell, in CII D16B nur die erste im Kopf (#4502). */
function mitAbschlaegen(format: InvoiceFormat, kind: "rechnung" | "storno"): InvoiceDocument {
  const abschlaege = [
    { number: "2026-030", issueDate: "2026-09-01", netto: 30_000 },
    { number: "2026-031", issueDate: "2026-09-15", netto: 20_000 },
  ].slice(0, kind === "storno" ? 1 : 2);
  const position = { quantity: 1000, unit: "Psch.", taxRate: 1900 } as const;
  const lines = [
    { ...position, description: "Beratung", unitPrice: 100_000 },
    ...abschlaege.map(({ number, issueDate, netto }) => ({
      ...position,
      description: `Abzüglich Abschlagsrechnung ${number} vom ${datumDeutsch(issueDate)}`,
      unitPrice: -netto,
      deductionOf: number,
    })),
  ];
  return {
    ...sampleDocument({ format, kind, lines }),
    variant: "schluss",
    deducted: abschlaege.map(({ number, issueDate }) => ({ number, issueDate })),
  };
}

export const SCHLUSSRECHNUNGEN: Record<string, InvoiceDocument> = Object.fromEntries(
  (["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const).flatMap((format) => [
    [`schluss-zwei-abschlaege-${format}`, mitAbschlaegen(format, "rechnung")],
    [`schluss-storno-${format}`, mitAbschlaegen(format, "storno")],
  ]),
);
