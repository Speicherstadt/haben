import type { BasisPoints, Cents } from "@haben/core";
import type { Tx } from "../../db/index.ts";
import type { Invoice } from "./invoices.ts";
import { InvoiceError } from "./invoice-error.ts";
import { ausDerVorgaengerBuchhaltung } from "./invoice-tax.ts";

export class NullsatzError extends InvoiceError {
  constructor(readonly netto: Cents) {
    super("Die Rechnung enthält Positionen zu 0 %, die als Nullsatz nach § 12 Abs. 3 UStG gemeldet würden. Prüfe sie und schreibe die Rechnung von Hand fest.");
    this.name = "NullsatzError";
  }
}

/**
 * Rückfrage bei „Regulär“ zu 0 % (#3550): Der Anteil gilt als Umsatz zum Nullsatz für Photovoltaik (§ 12 Abs. 3 UStG,
 * Kz 87); durchlaufende Posten und steuerfreie Umsätze gehören nicht dorthin. Geprüft wird die Steuerzeile, die gebucht
 * wird: Überschriften, Zeilen zu 0,00 € und sich aufhebende Positionen fragen deshalb nicht. Das Storno übernimmt das
 * Original und fragt nie, ebenso die Korrektur einer übernommenen Rechnung: Sie bucht ohne Kennzahl (invoice-booking-plan.ts).
 */
export async function pruefeNullsatz(
  tx: Tx,
  invoice: Pick<Invoice, "kind" | "taxTreatment">,
  taxes: readonly { rate: BasisPoints; base: Cents }[],
  corrects: Invoice | undefined,
  bestaetigt?: boolean,
): Promise<void> {
  if (bestaetigt || invoice.kind === "storno" || invoice.taxTreatment !== "regulaer") return;
  const netto = taxes.filter((t) => t.rate === 0).reduce((sum, t) => sum + t.base, 0);
  if (netto !== 0 && !(await ausDerVorgaengerBuchhaltung(tx, corrects))) throw new NullsatzError(netto);
}
