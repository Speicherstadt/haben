import type { ParsedLocation } from "@tanstack/react-router";

/**
 * Für `scrollRestoration` in router.tsx: Die Rollposition setzt der Router nur, wenn ein anderer Eintrag des Verlaufs
 * erscheint, nicht nach dem Neuladen derselben Seite (`router.invalidate()` nach dem Speichern).
 *
 * Er merkt sie sich zu Beginn jedes Ladens (`onBeforeLoad`) und setzt sie danach (`onRendered`), auch ohne neue Adresse;
 * wer währenddessen weiterrollt, spränge zurück (router-core 1.171 bis 1.173). Entfällt mit TanStack/router#9416.
 */
export function rollpositionNurBeimSeitenwechsel(): true | ((ziel: { location: ParsedLocation }) => boolean) {
  if (typeof document === "undefined") return true;
  const gerollt = new Set<EventTarget>();
  const zuletzt: { eintrag?: string } = {};
  document.addEventListener("scroll", ({ target }) => target && gerollt.add(target), { capture: true, passive: true });
  return ({ location }) => {
    const eintrag = location.state.__TSR_key ?? location.href;
    const neuGeladen = eintrag === zuletzt.eintrag;
    zuletzt.eintrag = eintrag;
    // Was gerollt wurde, hat der Router nach dem Laden vergessen. Ohne neue Meldung führte „Zurück“ später an die Stelle
    // vom Beginn des Ladens, und die Navigation spränge beim nächsten Seitenwechsel dorthin
    if (neuGeladen) for (const bereich of gerollt) bereich.dispatchEvent(new Event("scroll"));
    else gerollt.clear();
    return !neuGeladen;
  };
}
