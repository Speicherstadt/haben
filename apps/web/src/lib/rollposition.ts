import type { ParsedLocation } from "@tanstack/react-router";

/**
 * Für `scrollRestoration` in router.tsx: Die Rollposition setzt der Router nur, wenn ein anderer Eintrag des Verlaufs
 * erscheint, nicht nach dem Neuladen derselben Seite (`router.invalidate()` nach dem Speichern).
 *
 * Er merkt sie sich zu Beginn jedes Ladens (`onBeforeLoad`) und setzt sie danach (`onRendered`), auch ohne neue Adresse;
 * wer währenddessen weiterrollt, spränge zurück (router-core ab 1.171.16, zuletzt geprüft 1.173.1). TanStack/router#9416
 * behebt das: Mit einer Version, die den Fix enthält, wieder `scrollRestoration: true` setzen und diese Datei löschen.
 */
export function rollpositionNurBeimSeitenwechsel(): true | ((ziel: { location: ParsedLocation }) => boolean) {
  // Am Server rollt nichts; der Router schreibt dort nur sein Skript für das Neuladen im Browser in die Seite
  if (typeof document === "undefined") return true;
  const gerollt = new Set<EventTarget>();
  document.addEventListener("scroll", ({ target }) => target && gerollt.add(target), { capture: true, passive: true });
  // let: der zuletzt erschienene Eintrag, zum Vergleich nach dem nächsten Laden
  let zuletzt: string | undefined;
  return ({ location }) => {
    const eintrag = location.state.__TSR_key ?? location.href;
    const neuGeladen = eintrag === zuletzt;
    zuletzt = eintrag;
    // Was gerollt wurde, hat der Router nach dem Laden vergessen. Ohne neue Meldung führte „Zurück“ später an die Stelle
    // vom Beginn des Ladens, und die Navigation spränge beim nächsten Seitenwechsel dorthin
    if (neuGeladen) for (const bereich of gerollt) bereich.dispatchEvent(new Event("scroll"));
    else gerollt.clear();
    return !neuGeladen;
  };
}
