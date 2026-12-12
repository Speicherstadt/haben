import type { ReactNode } from "react";
import { useBreitenstufe } from "../lib/use-breitenstufe.ts";

/** Ab 520 px Breite stehen Kunde (vier von sechs Spalten) und Datum (zwei) nebeneinander, darunter alles untereinander */
export const kopfBreite = (px: number) => (px >= 520 ? "breit" : "schmal");

/**
 * Raster der Kopfkarte eines Editors (Kunde, Datum, Leistung; die Felder tragen `ek-kunde`, `ek-datum`). Es misst seine Breite
 * selbst und setzt `data-breite` erst nach der ersten Messung; bis dahin richtet styles.css es nach dem Fenster aus (#2991).
 */
export function EditorKopfRaster({ children }: { children: ReactNode }) {
  const raster = useBreitenstufe(kopfBreite);
  return (
    <div className="editor-kopf-grid" ref={raster.ref} data-breite={raster.breite}>
      {children}
    </div>
  );
}
