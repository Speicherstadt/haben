import { faelligeTermine, type DauerbelegStatus, type DauerbelegTermine } from "@haben/core";

/** Eine Vorlage, wie die Liste sie liefert: ob sie läuft und wann ihr nächster Termin ist */
export type FaelligeVorlage = DauerbelegTermine & { status: DauerbelegStatus };

export interface FaelligeBelege {
  /** Belege, die ein Lauf jetzt anlegt: je fälligem Termin einer, die verpassten eingeschlossen */
  anzahl: number;
  /** Ältester und jüngster Termin dieser Belege; null, wenn nichts fällig ist */
  erster: string | null;
  letzter: string | null;
  /** Vorlagen mit mindestens einem fälligen Termin */
  vorlagen: number;
}

/**
 * Was „fällige jetzt anlegen“ anlegt (#3094): Der Lauf macht je Termin einen Beleg, nicht je Vorlage
 * (dauerbelege-lauf.ts). Ein Dauerbeleg, der vor Monaten begann, holt alle verpassten Termine nach — deshalb zählt
 * der Knopf die Belege und nicht die Vorlagen, sonst steht dort „1 fällige“ und es entstehen dreizehn.
 */
export function faelligeBelege(vorlagen: readonly FaelligeVorlage[], heute: string): FaelligeBelege {
  const termine = vorlagen
    .filter((vorlage) => vorlage.status === "aktiv")
    .map((vorlage) => faelligeTermine(vorlage, heute))
    .filter((jeVorlage) => jeVorlage.length > 0);
  if (termine.length === 0) return { anzahl: 0, erster: null, letzter: null, vorlagen: 0 };
  // ISO-Daten sortieren alphabetisch richtig: erster Eintrag = ältester Termin
  const alle = termine.flat().sort();
  return {
    anzahl: alle.length,
    erster: alle[0]!,
    letzter: alle.at(-1)!,
    vorlagen: termine.length,
  };
}
