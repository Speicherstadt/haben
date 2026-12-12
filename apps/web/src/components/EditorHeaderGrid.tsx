import type { ReactNode } from "react";
import { useWidthStep } from "../lib/use-width-step.ts";

/** Ab 520 px Breite stehen Kunde (vier von sechs Spalten) und Datum (zwei) nebeneinander, darunter alles untereinander */
export const headerGridStep = (px: number) => (px >= 520 ? "breit" : "schmal");

/**
 * Raster der Kopfkarte eines Editors (Kunde, Datum, Leistung; die Felder tragen `ek-kunde`, `ek-datum`). Es misst seine Breite
 * selbst und setzt `data-breite` erst nach der ersten Messung; bis dahin richtet styles.css es nach dem Fenster aus (#2991).
 */
export function EditorHeaderGrid({ children }: { children: ReactNode }) {
  const grid = useWidthStep(headerGridStep);
  return (
    <div className="editor-kopf-grid" ref={grid.ref} data-breite={grid.step}>
      {children}
    </div>
  );
}
