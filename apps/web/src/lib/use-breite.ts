import { useEffect, useRef, useState } from "react";

/**
 * Breitenstufe eines Elements nach seiner eigenen Inhaltsbreite, gemessen mit `ResizeObserver` (#2611): Die Positionen des
 * Eingangsbelegs setzen sie als `data-breite`, wie `usePositionenBreite` in Rechnung und Angebot. Nicht über CSS `container-type`, weil Chromium 159 eine
 * Liste darin nach dem Schließen eines Auswahlblatts nicht mehr zeichnete. `stufe` liest die Breite in px; ändert sich, wonach
 * sie stuft (etwa eine weitere Spalte), misst `schluessel` neu. Bis zur ersten Messung gilt `anfang`.
 */
export function useBreite<B extends string>(stufe: (px: number) => B, anfang: B, schluessel: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState<B>(anfang);
  const stufeRef = useRef(stufe);
  stufeRef.current = stufe;
  // biome-ignore lint/correctness/useExhaustiveDependencies: schluessel misst neu, wenn sich die Stufen ändern
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const messen = (w: number) => {
      if (w > 0) setBreite(stufeRef.current(w));
    };
    messen(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) messen(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [schluessel]);
  return { ref, breite };
}
