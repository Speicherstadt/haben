/**
 * PDF eines festgeschriebenen Lieferscheins zum angenommenen Angebot (#2479): erst die Auftragsbestätigung, dann der
 * Lieferschein mit allen offenen Mengen. Erst beim Aufruf geladen, weil die Datenbank ihre Adresse erst nach setupTestDb kennt.
 */
export async function lieferscheinZumAngebot(quoteId: string) {
  const { createOrderConfirmation } = await import("./order-confirmations.ts");
  const { createDeliveryNoteDraft, deliveryNoteFile, finalizeDeliveryNote } = await import("./delivery-notes.ts");
  const { confirmation } = await createOrderConfirmation("test-user", { quoteId }, "2026-10-05", { id: crypto.randomUUID() });
  const { id } = await createDeliveryNoteDraft("test-user", confirmation.id, "2026-10-05");
  await finalizeDeliveryNote("test-user", id);
  return deliveryNoteFile(id);
}
