import { hatBewirtung } from "@haben/core";
import { useState } from "react";
import {
  type Bewirtungsdaten,
  type BewirtungFelder,
  bewirtungFelder,
  bewirtungFuerSpeichern,
  bewirtungsangaben,
  hinweisImFormular,
} from "./-beleg-bewirtung.ts";
import type { DocumentFields } from "./-beleg-felder.ts";
import type { PositionState } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/** Eingaben zur Bewirtung (#4055) neben den Feldern des Belegs; ohne Position der Bewirtung ruhen sie */
export function useBewirtung(data: Detail, fields: Pick<DocumentFields, "supplierName" | "documentDate" | "serviceFrom">, positionen: PositionState[]) {
  const daten: Bewirtungsdaten = data.bewirtung;
  const [felder, setFelder] = useState<BewirtungFelder>(() => bewirtungFelder(data.document, daten));
  const [geladen] = useState(positionen);
  return {
    felder,
    /** Trägt der Beleg eine Position der Bewirtung? Sonst fehlt der Abschnitt */
    vorhanden: hatBewirtung(positionen.map((p) => ({ category: p.category || null }))),
    angaben: bewirtungsangaben(felder, fields),
    /** Was vor dem Buchen noch fehlt; sperrt nichts */
    hinweis: hinweisImFormular(felder, fields, daten, { jetzt: positionen, geladen }),
    fuerSpeichern: bewirtungFuerSpeichern(felder, fields, daten, positionen),
    aendern: (patch: Partial<BewirtungFelder>) => setFelder((prev) => ({ ...prev, ...patch })),
    zuruecksetzen: () => setFelder(bewirtungFelder(data.document, daten)),
  };
}
