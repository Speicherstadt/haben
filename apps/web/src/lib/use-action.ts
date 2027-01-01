import { useState } from "react";
import { errorMessage } from "./format.ts";
import { SsoErneuerungAusnahme } from "./sso-vorab.ts";

/**
 * Geworfen, wenn die Person die Rückfrage vor dem Buchen abbricht (voranmeldung-rueckfrage.ts): Der Ablauf danach entfällt, und
 * `run` zeigt keine Meldung. Hier, weil jede Seite useAction beim Start lädt, die Rückfrage aber nicht.
 */
export const BUCHUNG_ABGEBROCHEN = new Error("Abgebrochen.");

export type Notice = {
  tone: "ok" | "danger" | "info";
  text: string;
  /** Die Aktion hat ihren Auslöser entfernt: Der Fokus geht auf die Meldung statt an den Anfang der Seite */
  fokus?: true;
  /** Rollt nicht ins Bild: Wer eine lange Liste abarbeitet, bliebe sonst nicht an seiner Stelle. Dass es geklappt hat, zeigt dort die Zeile */
  ruhig?: true;
} | null;

/**
 * Zustand einer Aktion: `busy` sperrt die Knöpfe gegen Doppelklick, Fehler landen als Meldung statt still im Nichts.
 * `run` liefert true, wenn die Arbeit ohne Fehler durchlief.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function run(work: () => Promise<unknown>, success?: string): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    try {
      await work();
      if (success) setNotice({ tone: "ok", text: success });
      return true;
    } catch (error) {
      if (!(error instanceof SsoErneuerungAusnahme || error === BUCHUNG_ABGEBROCHEN)) setNotice({ tone: "danger", text: errorMessage(error) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, notice, setNotice, run };
}
