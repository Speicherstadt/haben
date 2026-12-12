import { useLayoutEffect, useRef, useState } from "react";

/**
 * Breitenstufe eines Elements nach seiner eigenen Breite, gemessen mit ResizeObserver statt CSS `container-type`: Chromium 159
 * ließ Elemente in einem Size-Container im Editor vereinzelt weg, sie standen im DOM, waren aber nicht zu sehen (#2611, #2991).
 * `stufe` muss stabil bleiben (Funktion auf Modulebene oder `useCallback`), sonst misst jeder Render neu. `anfang` gilt bis zur
 * ersten Messung, also auf dem Server und bis zur Hydrierung.
 */
export function useBreitenstufe<T extends string>(stufe: (px: number) => T, anfang: T) {
  const ref = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState<T>(anfang);
  // Im Layout-Effekt: Die erste Messung gilt schon beim ersten Zeichnen, die Karte springt nach dem Einhängen nicht um
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const messen = (px: number) => {
      if (px > 0) setBreite(stufe(px));
    };
    messen(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) messen(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [stufe]);
  return { ref, breite };
}
