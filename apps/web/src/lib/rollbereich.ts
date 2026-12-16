/**
 * Ob das Element in einem Bereich steht, der waagrecht rollt (vergrößerter Beleg in der Seitenansicht, breite Tabelle).
 * Pfeil links und rechts und waagrechtes Wischen gehören dann ihm und nicht der Seite (WCAG 2.1.1).
 */
export function rolltWaagrecht(ziel: Element | null): boolean {
  for (let element = ziel; element && element !== document.body; element = element.parentElement) {
    // Ein Pixel Spiel wie in ScrollTable: Gerundete Breiten rollen nicht
    if (element.scrollWidth > element.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(element).overflowX)) return true;
  }
  return false;
}
