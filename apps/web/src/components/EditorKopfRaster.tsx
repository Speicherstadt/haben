import type { ReactNode } from "react";
import { useBreitenstufe } from "../lib/use-breitenstufe.ts";

/** Ab 520 px Breite stehen Kunde (vier von sechs Spalten) und Datum (zwei) nebeneinander, darunter alles untereinander */
export const kopfBreite = (px: number) => (px >= 520 ? "breit" : "schmal");

/**
 * Raster der ersten Karte eines Editors: in Rechnung und Angebot Kunde, Datum und Leistung (`editor-kopf-grid`, die Felder
 * tragen `ek-kunde`, `ek-datum`), im Eingangsbeleg die Belegdaten (`belegdaten-grid`, die Felder tragen `bd-…`, Leistung und
 * Bezahlung `beleg-leistung` und `beleg-bezahlung`). Es misst seine Breite selbst und setzt `data-breite` erst nach der ersten
 * Messung; bis dahin richtet styles.css es nach dem Fenster aus (#2991, #3008).
 */
export function EditorKopfRaster({ klasse = "editor-kopf-grid", children }: { klasse?: "editor-kopf-grid" | "belegdaten-grid"; children: ReactNode }) {
  const raster = useBreitenstufe(kopfBreite);
  return (
    <div className={klasse} ref={raster.ref} data-breite={raster.breite}>
      {children}
    </div>
  );
}
