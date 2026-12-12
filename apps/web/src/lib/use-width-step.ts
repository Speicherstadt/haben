import { useLayoutEffect, useRef, useState } from "react";

/**
 * Breitenstufe eines Elements nach seiner eigenen Breite, gemessen mit ResizeObserver statt CSS `container-type`: Chromium 159
 * ließ Elemente in einem Size-Container im Editor vereinzelt weg, sie standen im DOM, waren aber nicht zu sehen (#2611, #2991).
 * `toStep` muss stabil bleiben (Funktion auf Modulebene oder `useCallback`), sonst misst jeder Render neu. Bis zur ersten
 * Messung, also auf dem Server und bis zur Hydrierung, gilt `initial`; ohne `initial` ist die Stufe so lange `undefined`, und
 * das CSS kann das Element nach dem Fenster ausrichten.
 */
export function useWidthStep<T extends string>(toStep: (px: number) => T, initial?: T) {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<T | undefined>(initial);
  // Im Layout-Effekt: Beim Einhängen im Client gilt die erste Messung schon beim ersten Zeichnen
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (px: number) => {
      if (px > 0) setStep(toStep(px));
    };
    measure(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) measure(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [toStep]);
  return { ref, step };
}
