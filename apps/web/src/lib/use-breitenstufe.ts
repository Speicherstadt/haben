import { useLayoutEffect, useState } from "react";

/**
 * Breitenstufe eines Elements nach seiner Inhaltsbreite, gemessen mit ResizeObserver statt CSS `container-type`: Chromium 159
 * ließ Elemente in einem Size-Container im Editor vereinzelt weg, sie standen im DOM, waren aber nicht zu sehen (#2611, #2991).
 * `stufe` muss stabil bleiben (Funktion auf Modulebene oder `useCallback`), sonst misst jeder Render neu. Bis zur ersten
 * Messung, also auf dem Server und bis zur Hydrierung, gilt `anfang`; ohne `anfang` ist die Stufe so lange `undefined`, und
 * das CSS kann das Element nach dem Fenster ausrichten. `ref` ist ein Callback-Ref: So wird auch ein Element gemessen, das
 * erst später erscheint (angeheftete Spalte) oder ausgetauscht wird (Seitenansicht nach „Erneut versuchen“, #3008).
 */
export function useBreitenstufe<T extends string>(stufe: (px: number) => T, anfang?: T) {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [breite, setBreite] = useState<T | undefined>(anfang);
  // Im Layout-Effekt: Beim Einhängen im Client gilt die erste Messung schon beim ersten Zeichnen
  useLayoutEffect(() => {
    if (!element) return;
    const messen = (px: number) => {
      if (px > 0) setBreite(stufe(px));
    };
    messen(inhaltsbreite(element));
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) messen(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, stufe]);
  return { ref, breite };
}

/** Breite ohne Rahmen und Innenabstand, wie `contentRect` des ResizeObserver und `@container` sie messen */
function inhaltsbreite(el: HTMLElement): number {
  const stil = getComputedStyle(el);
  const rand = [stil.borderLeftWidth, stil.borderRightWidth, stil.paddingLeft, stil.paddingRight].map((px) => Number.parseFloat(px) || 0);
  return el.getBoundingClientRect().width - rand.reduce((summe, px) => summe + px, 0);
}
