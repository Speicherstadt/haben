import type { CSSProperties, ReactNode } from "react";

/**
 * Karte mit einklappbaren Abschnitten untereinander (DESIGN.md, Aufklappen): je Abschnitt ein `EinklappAbschnitt`, eine Zeile
 * über die ganze Karte mit Trennlinie, der Titel in fester Breite, die Auskunft dahinter. Bricht die Auskunft auf schmalen
 * Karten in eine eigene Zeile um, steht sie bündig unter dem Titel, nicht unter dem Pfeil. Den Zustand der Abschnitte hält die
 * Seite, wie bei jedem `EinklappAbschnitt`. Jedes Kind ist selbst ein `EinklappAbschnitt` (das CSS wählt mit `>`), keine eigene
 * Karte: Die stünde als Karte in der Karte.
 *
 * Als eigene Karte unter der Seite tragen die Abschnitte `ebene={2}`. `inKarte` setzt dieselben Zeilen in eine Karte, die schon
 * da ist (Jahreserklärung, #355): ohne eigene Fläche und ohne Linie außen herum, bündig mit deren Inhalt; die Abschnitte bleiben
 * dann `h3` unter der Überschrift der Karte.
 */
export function Accordion({ children, style, inKarte = false }: { children: ReactNode; style?: CSSProperties; inKarte?: boolean }) {
  if (inKarte)
    return (
      <div className="accordion accordion-in-karte" style={style}>
        {children}
      </div>
    );
  return (
    <section className="card accordion" style={style}>
      {children}
    </section>
  );
}
