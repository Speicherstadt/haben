/**
 * Geworfen, wenn die Person die Rückfrage vor dem Buchen abbricht (voranmeldung-rueckfrage.ts): Der Ablauf danach entfällt, und
 * useAction zeigt keine Meldung. Eigene Datei, weil useAction beim ersten Aufruf jeder Seite lädt, die Rückfrage aber nicht.
 */
export const BUCHUNG_ABGEBROCHEN = new Error("Abgebrochen.");
