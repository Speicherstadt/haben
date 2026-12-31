import { periodKey, type VatPeriod } from "@haben/core";
import { type BetroffeneVoranmeldung, zusammenfassen } from "./voranmeldung-frage.ts";

/*
 * Ablauf der Rückfrage vor einer Buchung, die eine abgegebene Voranmeldung ändert (#4413). Beleg, Bank und Rechnung fragen gleich:
 * Sie umhüllen den Aufruf, der bucht, und VoranmeldungFrage im Layout zeigt Dialog und Meldung. Die Meldung danach steht im
 * Layout, weil „Buchen und weiter“ und der Bankabgleich gleich zum nächsten Eintrag wechseln.
 */

export type Buchungsart = "buchen" | "festschreiben";

type Rueckfrage = { status: "voranmeldung"; betroffen: BetroffeneVoranmeldung[] };

export type VoranmeldungStand =
  | { art: "ruhig" }
  | { art: "frage"; betroffen: readonly BetroffeneVoranmeldung[]; aktion: Buchungsart; ausloeser: Element | null; antwort: (ja: boolean) => void }
  | { art: "gebucht"; zeitraeume: readonly VatPeriod[]; aktion: Buchungsart };

const RUHIG: VoranmeldungStand = { art: "ruhig" };
const listeners = new Set<() => void>();
const jetzt: { stand: VoranmeldungStand } = { stand: RUHIG };

function setStand(next: VoranmeldungStand) {
  jetzt.stand = next;
  for (const listener of listeners) listener();
}

export const voranmeldungStand = () => jetzt.stand;
export const voranmeldungStandServer = () => RUHIG;
export function subscribeVoranmeldung(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const schliesseVoranmeldungHinweis = () => setStand(RUHIG);

/** Geworfen, wenn die Person die Rückfrage abbricht: Der Ablauf danach entfällt, und useAction zeigt keine Meldung */
export const BUCHUNG_ABGEBROCHEN = new Error("Abgebrochen.");

/** Fragt nach und liefert bei „Trotzdem buchen“ die bestätigten Zeiträume für den zweiten Aufruf, sonst null */
export async function frageVoranmeldung(
  betroffen: readonly BetroffeneVoranmeldung[],
  aktion: Buchungsart,
  ausloeser: Element | null = null,
): Promise<string[] | null> {
  const zusammen = zusammenfassen(betroffen);
  const ja = await new Promise<boolean>((antwort) => setStand({ art: "frage", betroffen: zusammen, aktion, ausloeser, antwort }));
  setStand(RUHIG);
  return ja ? zusammen.map(periodKey) : null;
}

/** Nach dem Buchen: welche Voranmeldungen sich geändert haben, mit dem Weg dorthin */
export const meldeGebucht = (betroffen: readonly BetroffeneVoranmeldung[], aktion: Buchungsart) =>
  setStand({ art: "gebucht", zeitraeume: zusammenfassen(betroffen), aktion });

const istRueckfrage = (ergebnis: unknown): ergebnis is Rueckfrage =>
  typeof ergebnis === "object" && ergebnis !== null && "status" in ergebnis && ergebnis.status === "voranmeldung";

/**
 * Umhüllt eine Server Function, die bucht: Antwortet sie mit der Rückfrage, fragt der Dialog, und mit der Bestätigung geht derselbe
 * Aufruf noch einmal hinaus. Beim Abbrechen wirft er BUCHUNG_ABGEBROCHEN, gebucht ist dann nichts. `gebucht` sagt, ob das Ergebnis
 * schon die Buchung ist oder eine andere Rückfrage.
 */
export function mitVoranmeldungFrage<D, T>(
  aufruf: (optionen: { data: D & { voranmeldungen?: string[] } }) => Promise<T | Rueckfrage>,
  aktion: Buchungsart = "buchen",
  gebucht: (ergebnis: T) => boolean = () => true,
) {
  return async ({ data }: { data: D }): Promise<T> => {
    const ausloeser = globalThis.document?.activeElement ?? null;
    // Ruft sich nach jeder Bestätigung wieder auf, weil inzwischen eine weitere Voranmeldung abgegeben sein kann
    const buche = async (voranmeldungen: string[] | undefined, gefragt: readonly BetroffeneVoranmeldung[]): Promise<T> => {
      const ergebnis = await aufruf({ data: { ...data, voranmeldungen } });
      if (istRueckfrage(ergebnis)) {
        const bestaetigt = await frageVoranmeldung(ergebnis.betroffen, aktion, ausloeser);
        if (!bestaetigt) throw BUCHUNG_ABGEBROCHEN;
        return buche(bestaetigt, ergebnis.betroffen);
      }
      if (gefragt.length > 0 && gebucht(ergebnis)) meldeGebucht(gefragt, aktion);
      return ergebnis;
    };
    return buche(undefined, []);
  };
}
