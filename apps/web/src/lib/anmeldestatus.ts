/**
 * Anmeldestatus der angezeigten Seite für `beforeLoad` des App-Layouts (`routes/_app.tsx`, #2250). TanStack Router führt
 * `beforeLoad` bei jeder Änderung der Adresse aus, auch wenn eine Liste nach einer Tipp-Pause nur ihre Suche hineinschreibt,
 * und beim Vorladen eines Links. Bleibt der Pfad der angezeigten Seite, gilt deren Stand weiter, statt `getAuthState` am
 * Server neu abzufragen; ein Seitenwechsel und `router.invalidate` fragen neu. Das ist nur die Weiche der Oberfläche: Die
 * Server Functions prüfen Sitzung und Rolle bei jeder Anfrage selbst (`authMiddleware`).
 *
 * Gemerkt wird nur aus einem Effekt des Layouts, also nur im Browser; am Server, wo dasselbe Modul für alle Anfragen und
 * Nutzer gilt, bleibt der Speicher leer, und `fuer` liefert dort ohnehin nichts.
 */
export function anzeigeStand<T>() {
  let angezeigt: { pfad: string; stand: T } | undefined;
  return {
    /** Nach dem Anzeigen einer Seite im Layout, mit ihrem Pfad ohne Suchparameter */
    merken(pfad: string, stand: T): void {
      angezeigt = { pfad, stand };
    },
    /** Beim Abmelden und wenn das Layout verschwindet (Anmeldung, Einrichtung, Einladung): Der nächste Eintritt fragt neu */
    vergessen(): void {
      angezeigt = undefined;
    },
    /**
     * Der Stand der angezeigten Seite, wenn die Navigation auf demselben Pfad bleibt (nur Suchparameter ändern sich) und
     * `router.invalidate` das Layout nicht für ungültig erklärt hat (Firma, Zeichen, eigene Seiten, Rolle); sonst nichts
     */
    fuer(pfad: string, ungueltig: boolean): T | undefined {
      if (typeof document === "undefined" || ungueltig || angezeigt?.pfad !== pfad) return undefined;
      return angezeigt.stand;
    },
  };
}

/** Meldung der Server Functions ohne gültige Sitzung (`middleware.ts`, Antwort 401); der Browser erkennt sie daran */
export const NICHT_ANGEMELDET = "Nicht angemeldet. Bitte neu anmelden.";

/** Ob ein Fehler, etwa aus einem Loader, die Ablehnung ohne gültige Sitzung ist */
export function nichtAngemeldet(error: unknown): boolean {
  return error instanceof Error && error.message === NICHT_ANGEMELDET;
}

/**
 * Höchstens einmal in zehn Sekunden neu prüfen: Meldet der Server zur Sitzung noch einen Nutzer, während ein Loader
 * weiter ablehnt, liefe Prüfen und Ablehnen sonst im Kreis. Der Zeitpunkt der letzten Prüfung steht im Speicher.
 */
export function neuPruefenErlaubt(speicher: { zuletzt: number }, jetzt = Date.now()): boolean {
  if (jetzt - speicher.zuletzt < 10_000) return false;
  speicher.zuletzt = jetzt;
  return true;
}
