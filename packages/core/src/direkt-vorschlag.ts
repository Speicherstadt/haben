import type { EigenesKonto, KategorieAngabe } from "./direkt-kategorie.ts";

/**
 * Aktive Kostenstellen, mit denen eine Art früher gebucht wurde (#3325, #4522), je Dimension jede einmal; `null` heißt: seit
 * es eine davon gibt, auch ohne. Eindeutig ist nur ein einzelner Wert.
 */
export interface GelernteKostenstellen {
  kost1?: readonly (string | null)[];
  kost2?: readonly (string | null)[];
}

/** Die früher immer gewählte Kostenstelle; `null`, wenn sie wechselte oder es keine gibt */
export const eindeutigeKostenstelle = (gelernt: readonly (string | null)[] | undefined): string | null => (gelernt?.length === 1 ? gelernt[0]! : null);

/** Vorschlag für eine Buchung ohne Rechnung, etwa aus matching-direkt.ts und gruendung.ts */
export interface DirectSuggestion {
  kind:
    | "privat"
    | "spende"
    | "geldtransit"
    | "ustVorauszahlung"
    | "sondervorauszahlung"
    | "gebuehren"
    | "mahnerloes"
    | "mahngebuehrGezahlt"
    | "verzugszinsGezahlt"
    | "lohnsteuer"
    | "sozialversicherung"
    | "zinsertrag"
    | "kategorie"
    | "aufladung";
  reasons: string[];
  /** Einzahlung auf das Stammkapital (#4172): gebucht wie „privat“, in der Liste mit eigenem Text */
  stammeinlage?: true;
  /** Nur bei „kategorie“ und „aufladung“: Kategorie und Steuersatz, wie früher gebucht (#324, #1356) */
  kategorie?: KategorieAngabe;
  /** Eigenes Zins- oder Privatkonto der früheren Buchungen (#3593); das einer Kategorie steht in `kategorie` */
  ownAccount?: EigenesKonto;
  /** Kostenstellen der früheren Buchungen (#4522) */
  kosten?: GelernteKostenstellen;
  /** Eigene Buchungsregel, die diesen Vorschlag erzeugt hat (#4497) */
  regel?: { id: string; beschreibung: string };
  /**
   * Nur mit Gegenbuchung vorschlagen: Gegenpartei „PayPal“ auf der Bank kann auch ein mit PayPal bezahlter Einkauf sein;
   * Geldtransit ist es erst, wenn im Konto des Dienstleisters die passende Auszahlung steht.
   */
  requiresCounterpart?: boolean;
  /** Ausgleich der Kreditkartenabrechnung: Die Gegenbuchung sucht `kartenausgleichGegenkonten` (#521) */
  kartenausgleich?: boolean;
  /** Bei Geldtransit: das eigene Konto auf der Gegenseite */
  counterAccountId?: string;
}
