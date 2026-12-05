/**
 * PDF eines festgeschriebenen Lieferscheins zum angenommenen Angebot (#2479): erst die Auftragsbestätigung, dann der
 * Lieferschein mit allen offenen Mengen. Erst beim Aufruf geladen, weil die Datenbank ihre Adresse erst nach setupTestDb kennt.
 */
export async function lieferscheinZumAngebot(quoteId: string) {
  const { confirmationQuotePreview, createOrderConfirmation } = await import("./order-confirmations.ts");
  const { createDeliveryNoteDraft, finalizeDeliveryNote } = await import("./delivery-notes.ts");
  const { deliveryNoteFile } = await import("./delivery-notes-read.ts");
  // Die Bestätigung liegt frühestens am Tag der Annahme (#2499)
  const { decidedOn } = await confirmationQuotePreview(quoteId);
  const { confirmation } = await createOrderConfirmation("test-user", { quoteId }, decidedOn, { id: crypto.randomUUID() });
  const { id } = await createDeliveryNoteDraft("test-user", confirmation.id, decidedOn);
  await finalizeDeliveryNote("test-user", id);
  return deliveryNoteFile(id);
}
