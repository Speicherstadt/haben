import type { BasisPoints } from "@haben/core";
import { eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { today } from "../../today.ts";
import { confirmationAfterChange, taxRateDate } from "./average-rate-confirmation.ts";
import type { Document } from "./documents.ts";

/** Der Haken beim Speichern oder neuen Auslesen: gegen die gespeicherten Beträge, bevor sie ersetzt werden */
export async function confirmationOnSave(
  tx: Tx,
  previous: Pick<Document, "id" | "averageTaxRateApplies" | "documentDate" | "serviceFrom" | "serviceTo" | "reverseCharge">,
  next: {
    applies: boolean;
    forRate?: BasisPoints | null;
    rates: readonly BasisPoints[];
    documentDate: string | null;
    serviceFrom: string | null;
    serviceTo: string | null;
    reverseCharge: string | null;
  },
): Promise<boolean> {
  const stored = await tx
    .select({ taxRate: schema.documentAmounts.taxRate })
    .from(schema.documentAmounts)
    .where(eq(schema.documentAmounts.documentId, previous.id));
  const todayIso = today();
  return confirmationAfterChange(
    {
      applies: previous.averageTaxRateApplies,
      rates: stored.map((a) => a.taxRate),
      date: taxRateDate(previous, todayIso),
      reverseCharge: previous.reverseCharge,
    },
    { applies: next.applies, forRate: next.forRate, rates: next.rates, date: taxRateDate(next, todayIso), reverseCharge: next.reverseCharge },
  );
}
