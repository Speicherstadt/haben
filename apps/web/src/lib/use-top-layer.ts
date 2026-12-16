import { useId, useLayoutEffect, useRef } from "react";
import { alignsEnd, fallbackPosition, type Visible } from "./option-list-position.ts";

/**
 * Die Liste legt sich per CSS an das Feld (Anchor Positioning mit Ausweichen, styles.css); fehlt das, misst `fallbackPosition`.
 * Dieselben Werte wie `@supports` in styles.css: Firefox 147 kennt `anchor-name`, aber `block-end` in `position-area` erst ab 148
 */
const anchorPositioning = () =>
  typeof CSS !== "undefined" &&
  ["anchor-name: --a", "position-area: block-end span-inline-end", "position-try-fallbacks: flip-block"].every((rule) => CSS.supports(rule));

/**
 * Die offene Liste als Popover in der obersten Ebene (`popover="manual"`): Kein rollender Vorfahr schneidet sie ab, auch
 * nicht das Formular eines Dialogs, und sie liegt über dem Dialog selbst. Im DOM bleibt sie, wo sie ist, im Feld: Klick
 * daneben, Blur und `aria-controls` sehen sie dort, Schrift und Farben erbt sie vom Feld. Das Feld ist ihr Elternelement;
 * sein Steuerelement (`role="combobox"`) bekommt einen eigenen `anchor-name`. Ohne Anchor Positioning legt die Messung sie
 * am Fenster an das Feld, neu beim Rollen und wenn sich das Fenster ändert.
 *
 * Ist das Feld aus einem rollenden Vorfahren gerollt (etwa dem Formular eines Dialogs) oder dort unter dessen stehende
 * Knopfzeile gerutscht, meldet `onOutOfView` das, und der Aufrufer schließt die Liste; sonst stünde sie ohne Feld über Titel
 * oder Knopfzeile, und Tab übernähme einen Treffer, den niemand sieht. Das Abschneiden durch rollende Vorfahren messen
 * IntersectionObserver mit dem jeweiligen Vorfahren als `root`, das Verdecken beim Rollen eines solchen Bereichs `hidden`.
 * `position-visibility: anchors-visible` leistet beides im Top-Layer nicht (Chrome 159 lässt die Liste stehen) und blendete
 * nur aus.
 *
 * Rollt das Fenster selbst, schließt die Liste nicht: `scrollIntoView` auf einem Eintrag der Liste (Playwright vor jedem
 * Klick, Hilfsmittel beim Ansteuern) darf das Feld nicht aus dem Bild schieben und die Liste unter dem Klick schließen;
 * `styles.css` hebt dafür bei offener Liste auch `scroll-padding-block` an `html` auf.
 *
 * Ohne `on` (im Blatt am Handy) tut der Hook nichts: Die Liste steht dort im Dialog.
 */
export function useTopLayer(onOutOfView: () => void, on = true) {
  const ref = useRef<HTMLDivElement>(null);
  const outOfView = useRef(onOutOfView);
  outOfView.current = onOutOfView;
  const anchor = `--option-list-${useId().replace(/[^\w-]/g, "")}`;
  useLayoutEffect(() => {
    const popup = ref.current;
    const field = popup?.parentElement;
    if (!on || !popup || !field) return;
    const control = field.querySelector<HTMLElement>(':scope > [role="combobox"]') ?? field;
    const anchored = anchorPositioning();
    if (anchored) {
      control.style.setProperty("anchor-name", anchor);
      popup.style.setProperty("position-anchor", anchor);
    }
    // React zeichnet Effekte im Entwicklungsmodus zweimal; ein zweites showPopover() würfe
    if (!popup.matches(":popover-open")) popup.showPopover();
    const observers = scrollAncestors(control).map((root) => {
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting === false) outOfView.current();
        },
        { root },
      );
      observer.observe(control);
      return observer;
    });
    const measure = () => (anchored ? alignAnchored(popup, field) : placeFallback(popup, field));
    // Rollt die Liste selbst, bleibt die Lage; nur Rollen um sie herum verschiebt das Feld. Mit Anchor Positioning folgt
    // die Liste von selbst, nur die Seite wird beim Ändern des Fensters oder der Treffer neu bestimmt
    const onScroll = (event: Event) => {
      if (popup.contains(event.target as Node)) return;
      if (!anchored) measure();
      if (event.target instanceof Element && hidden(control, field, popup)) outOfView.current();
    };
    // Andere Treffer ändern Höhe und Breite der Liste: neu messen, bevor der Browser zeichnet
    const content = new MutationObserver(measure);
    content.observe(popup, { childList: true, subtree: true, characterData: true });
    measure();
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    if (!anchored) {
      // Die Bildschirmtastatur und das Zoomen ändern nur den sichtbaren Teil des Fensters (visualViewport)
      window.visualViewport?.addEventListener("resize", measure);
      window.visualViewport?.addEventListener("scroll", measure);
    }
    window.addEventListener("resize", measure);
    return () => {
      for (const observer of observers) observer.disconnect();
      content.disconnect();
      control.style.removeProperty("anchor-name");
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
    };
  }, [anchor, on]);
  return ref;
}

const isScrollable = (overflow: string) => overflow === "auto" || overflow === "scroll";

/**
 * Rollende Vorfahren des Felds ohne das Fenster selbst (`html`, `body`): Dort kann das Feld aus dem sichtbaren Bereich
 * gerollt werden, während die Liste in der obersten Ebene stehen bliebe. Das Fenster selbst zählt nicht.
 */
export function scrollAncestors(
  element: Pick<Element, "parentElement">,
  styleOf: (node: Element) => Pick<CSSStyleDeclaration, "overflowX" | "overflowY"> = getComputedStyle,
  stopAt: readonly (Element | null)[] = typeof document === "undefined" ? [] : [document.body, document.documentElement],
): Element[] {
  const roots: Element[] = [];
  for (let parent = element.parentElement; parent && !stopAt.includes(parent); parent = parent.parentElement) {
    const { overflowX, overflowY } = styleOf(parent);
    if (isScrollable(overflowX) || isScrollable(overflowY)) roots.push(parent);
  }
  return roots;
}

/**
 * Ist vom Feld nichts mehr zu sehen? Prüft oben, mittig und unten in der Mitte des Steuerelements, was dort zuoberst liegt,
 * die eigene Liste übergangen; liegt an keiner der Stellen das Feld, verdeckt es etwas oder es ist aus dem Fenster gerollt
 */
function hidden(control: HTMLElement, field: HTMLElement, popup: HTMLElement) {
  if (typeof document.elementsFromPoint !== "function") return false;
  const r = control.getBoundingClientRect();
  const x = r.left + r.width / 2;
  return [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2].every((y) => {
    const top = document.elementsFromPoint(x, y).find((element) => !popup.contains(element));
    return !top || !field.contains(top);
  });
}

/** Mit Anchor Positioning: nur die Seite (`alignsEnd`), oben oder unten wählt das CSS */
function alignAnchored(popup: HTMLElement, field: HTMLElement) {
  delete popup.dataset.align;
  if (alignsEnd(field.getBoundingClientRect(), popup.offsetWidth, document.documentElement.clientWidth)) popup.dataset.align = "end";
}

/** Ohne Anchor Positioning: Lage am Fenster aus `fallbackPosition`, direkt am Element, ohne neues Rendern */
function placeFallback(popup: HTMLElement, field: HTMLElement) {
  // Die Obergrenze aus dem CSS (etwa 70dvh) ändert sich mit dem Fenster, beim Drehen des Handys: ohne die gemessene Höhe
  // am Element lesen, gleich danach steht die neue dort, ohne dass der Browser dazwischen zeichnet
  popup.style.maxHeight = "";
  const maxAllowed = Number.parseFloat(getComputedStyle(popup).maxHeight) || Number.POSITIVE_INFINITY;
  const rect = field.getBoundingClientRect();
  popup.style.width = `${rect.width}px`;
  // Die Liste rollt in sich; ihr ganzer Inhalt ist die Summe der Teile (Liste, Hinweise, Fußzeile) und der Rahmen
  const height = [...popup.children].reduce((sum, child) => sum + child.scrollHeight, popup.offsetHeight - popup.clientHeight);
  const next = fallbackPosition({
    field: rect,
    viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
    visible: visibleArea(),
    height,
    maxAllowed,
    width: popup.offsetWidth,
  });
  Object.assign(popup.style, {
    top: next.top === null ? "auto" : `${next.top}px`,
    bottom: next.bottom === null ? "auto" : `${next.bottom}px`,
    left: `${next.left}px`,
    maxHeight: `${next.maxHeight}px`,
  });
}

/** Der sichtbare Teil des Fensters in dessen Koordinaten: ohne Bildschirmtastatur, beim Zoomen nur der Ausschnitt */
function visibleArea(): Visible {
  const visual = window.visualViewport;
  if (!visual) return { top: 0, bottom: window.innerHeight, left: 0, right: document.documentElement.clientWidth };
  return { top: visual.offsetTop, bottom: visual.offsetTop + visual.height, left: visual.offsetLeft, right: visual.offsetLeft + visual.width };
}
