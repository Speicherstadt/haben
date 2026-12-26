import { useEffect, useRef } from "react";

interface Stelle {
  knopf: HTMLElement;
  karte: HTMLElement | null;
  /** Die Knöpfe der Karte, der nächste zuerst, dann die davor */
  weitere: HTMLElement[];
}

/**
 * Nimmt eine Aktion ihre eigene Zeile aus der Liste, geht der Fokus auf den nächsten Knopf derselben Karte, ohne weitere auf ihre
 * Überschrift, ohne Karte auf das Element `ersatz` (docs/barrierefreiheit.md). Der zurückgegebene Aufruf merkt sich den Knopf vor
 * der Aktion, null vergisst ihn, wenn sie scheitert. Hat inzwischen etwas anderes den Fokus, bleibt er dort.
 */
export function useFokusInListe(gesperrt: boolean, ersatz: string): (knopf: HTMLElement | null) => void {
  const stelle = useRef<Stelle | null>(null);
  // Nach jedem Rendern: Die Zeile geht erst mit den neuen Daten, und die übrigen Knöpfe sind bis zum Ende der Aktion gesperrt
  useEffect(() => {
    const { current } = stelle;
    if (!current || gesperrt || current.knopf.isConnected) return;
    stelle.current = null;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const { karte, weitere } = current;
    const ziel = weitere.find((k) => k.isConnected) ?? (karte?.isConnected ? karte.querySelector<HTMLElement>("h2") : document.getElementById(ersatz));
    ziel?.focus();
  });
  return (knopf) => {
    const karte = knopf?.closest<HTMLElement>(".card") ?? null;
    const alle = [...(karte?.querySelectorAll<HTMLElement>("button") ?? [])];
    const hier = knopf ? alle.indexOf(knopf) : -1;
    stelle.current = knopf && { knopf, karte, weitere: [...alle.slice(hier + 1), ...alle.slice(0, Math.max(hier, 0)).reverse()] };
  };
}
