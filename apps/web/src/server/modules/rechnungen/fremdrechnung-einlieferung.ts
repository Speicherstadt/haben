import { proposalOfRead, readForeignFile, type ForeignInvoiceProposal } from "./fremdrechnung.ts";
import { isCancellation } from "./fremdstorno-pruefung.ts";

/*
 * Was Haben beim Einliefern über die REST-API über die Datei sagt (#297), bevor der Nutzer sie übernimmt: Rechnung oder
 * Storno (nur aus einer E-Rechnung erkennbar), die stornierte Rechnung und die Hinweise, die auch das Formular zeigt.
 */

export type ForeignDeliveryKind = "rechnung" | "storno" | "unbekannt";

export async function foreignDeliveryCheck(
  file: { bytes: Uint8Array; filename: string; mimeType: string },
  angaben: Record<string, unknown> | null,
): Promise<{ art: ForeignDeliveryKind; proposal: ForeignInvoiceProposal }> {
  const read = await readForeignFile(file);
  const art: ForeignDeliveryKind = !read || read === "unlesbar" ? "unbekannt" : isCancellation(read.invoice) ? "storno" : "rechnung";
  return { art, proposal: await proposalOfRead(read, art === "storno" ? null : angaben) };
}
