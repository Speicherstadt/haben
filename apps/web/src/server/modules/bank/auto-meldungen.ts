// Ergebnis eines Laufs der Automatik (auto-zuordnung.ts, auto-gebuehren.ts)

/** Was die Automatik zu einem Umsatz meldet, statt zu buchen */
export interface Meldung {
  umsatzId: string;
  text: string;
}

export interface AutoLauf {
  gebucht: number;
  meldungen: Meldung[];
}
