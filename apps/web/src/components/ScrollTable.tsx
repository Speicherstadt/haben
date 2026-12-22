import { useEffect, useRef, useState, type HTMLAttributes, type RefObject, type TableHTMLAttributes } from "react";

/** Der Schatten an einer Kante ist voll, sobald 16px dahinter liegen, und wächst bis dahin mit (wie SheetScroll) */
const randStaerke = (rest: number) => String(rest <= 1 ? 0 : Math.min(rest / 16, 1));

/**
 * Wie viel links und rechts hinter dem Rand liegt, als --rand-start und --rand-ende für den Schatten an der Kante
 * (styles.css). Direkt am Element statt über den Zustand: Das läuft bei jedem Scrollschritt
 */
function raender(element: HTMLElement) {
  const links = Math.abs(element.scrollLeft);
  element.style.setProperty("--rand-start", randStaerke(links));
  element.style.setProperty("--rand-ende", randStaerke(element.scrollWidth - element.clientWidth - links));
}

/** true, solange das Element breiter ist als sein Platz und deshalb waagrecht scrollt; hält die Schatten an den Kanten nach */
export function useScrolls(ref: RefObject<HTMLElement | null>): boolean {
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const check = () => {
      setScrolls(element.scrollWidth > element.clientWidth + 1);
      raender(element);
    };
    const scroll = () => raender(element);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    // Auch den Inhalt: Er wird breiter, ohne dass der Rahmen seine Größe ändert
    for (const child of element.children) observer.observe(child);
    // Und neue Kinder, etwa einen gerade gespeicherten Tag: Er macht den Inhalt breiter, ohne dass sich ein altes Maß ändert
    const children = new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof Element) observer.observe(node);
      check();
    });
    children.observe(element, { childList: true });
    element.addEventListener("scroll", scroll, { passive: true });
    return () => {
      observer.disconnect();
      children.disconnect();
      element.removeEventListener("scroll", scroll);
    };
  }, [ref]);
  return scrolls;
}

/**
 * Tabelle, die am Handy in der Karte waagrecht scrollt (.report-table unter 720 px). Ist sie breiter
 * als ihr Platz, nimmt sie den Tastaturfokus an, damit sich der Rest mit den Pfeiltasten erreichen
 * lässt (WCAG 2.1.1), und ein Schatten zeigt die Kante, hinter der es weitergeht; passt sie, bleibt sie
 * aus der Tab-Reihenfolge.
 */
export function ScrollTable(props: TableHTMLAttributes<HTMLTableElement>) {
  const ref = useRef<HTMLTableElement>(null);
  const scrolls = useScrolls(ref);
  return <table ref={ref} tabIndex={scrolls ? 0 : undefined} {...props} />;
}

/**
 * Waagrecht scrollender Rahmen um eine Tabelle (.table-scroll) mit demselben Fokusverhalten wie
 * ScrollTable, dazu als benannter Bereich; nötig für Tabellen, die nicht selbst scrollen (.data-table im Archiv). Die
 * Tabelle darin scrollt nie selbst (styles.css), sonst bliebe der Rahmen ohne Überlauf und ohne Fokus.
 */
export function ScrollBox({ label, ...props }: HTMLAttributes<HTMLDivElement> & { label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const scrolls = useScrolls(ref);
  return (
    // biome-ignore lint/plugin: das ist der Rahmen, den die Regel verlangt
    <div
      ref={ref}
      className="table-scroll"
      tabIndex={scrolls ? 0 : undefined}
      role={scrolls ? "region" : undefined}
      aria-label={scrolls ? label : undefined}
      {...props}
    />
  );
}
