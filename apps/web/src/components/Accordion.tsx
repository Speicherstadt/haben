import type { CSSProperties, ReactNode } from "react";

/**
 * Karte mit einklappbaren Abschnitten untereinander (DESIGN.md, Felder): je Abschnitt ein `EinklappAbschnitt` mit `ebene={2}`,
 * eine Zeile über die ganze Karte mit Trennlinie, der Titel in fester Breite, die Auskunft dahinter. Bricht die Auskunft
 * auf schmalen Karten in eine eigene Zeile um, steht sie bündig unter dem Titel, nicht unter dem Pfeil. Den Zustand der
 * Abschnitte hält die Seite, wie bei jedem `EinklappAbschnitt`. Jedes Kind ist selbst ein `EinklappAbschnitt` (das CSS wählt
 * mit `>`), keine eigene Karte: Die stünde als Karte in der Karte.
 */
export function Accordion({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <section className="card accordion" style={style}>
      {children}
    </section>
  );
}
