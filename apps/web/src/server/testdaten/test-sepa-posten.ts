/** Posten einer SEPA-Datei, wie die Seite „Überweisungen“ sie schickt: mit der IBAN, die sie gerade zeigt */
export async function sepaPosten(documentId: string, skonto = false) {
  const { transferCandidates } = await import("../modules/bank/index.ts");
  const c = (await transferCandidates()).find((x) => x.documentId === documentId);
  return { documentId, iban: c?.iban ?? "", skonto };
}
