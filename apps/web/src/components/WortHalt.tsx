import type { PageText } from "@speicherstadt/pdf/text-layer";
import type { PdfViewer } from "@speicherstadt/pdf/viewer";
import { type CSSProperties, type FocusEvent, type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { betrete, istPfeil, naechsterOrt, type Pfeil, vorwaerts, type Wortort, type Wortzeilen, wortzeilen } from "../lib/belegwoerter.ts";
import { WORT_GRUPPE } from "../lib/tastenkuerzel.ts";
import { useTastenkuerzel } from "../lib/use-tastenkuerzel.ts";
import type { WortKlick } from "./Belegansicht.tsx";
import { useFundstellen } from "./Fundstellen.tsx";

/*
 * Ein Wort des Belegs mit der Tastatur wählen (#2289): ein einziger Halt mit Tab für alle Wörter, damit der Weg zum
 * Formular kurz bleibt. Die Pfeiltasten gehen von Wort zu Wort, auch auf die nächste Seite, Enter übernimmt es wie ein
 * Klick. Der Halt liegt in Habens Ebene über der Seite wie die Fundstellen, die Textebene des Viewers bleibt, wie sie ist.
 */

/** Wo der Halt steht */
interface Halt {
  seite: number;
  blatt: PageText;
  zeilen: Wortzeilen;
  ort: Wortort;
}

/** Eine Seite mit ihren Zeilen; null ohne Wörter: ein Scan, oder der Text ließ sich nicht holen */
async function leseSeite(text: (seite: number) => Promise<PageText>, seite: number): Promise<Omit<Halt, "ort"> | null> {
  const blatt = await text(seite);
  const zeilen = wortzeilen(blatt);
  return zeilen.length > 0 ? { seite, blatt, zeilen } : null;
}

/** Ob der Fokus auf einem Wort oder der Nummer einer Fundstelle steht: Rollt die Ansicht dorthin, bleibt der Halt, wo er ist */
const fokusAufSeite = () => Boolean(document.activeElement?.closest(".wort-ebene, .fund-ebene"));

/** Stellt den Halt auf das erste Wort der gezeigten Seite, außer inzwischen ist eine andere gezeigt oder der Fokus steht darauf */
async function aufGezeigteSeite(text: (seite: number) => Promise<PageText>, gezeigt: RefObject<number>, setHalt: (halt: Halt | null) => void) {
  const seite = gezeigt.current;
  const da = await leseSeite(text, seite);
  if (seite === gezeigt.current && !fokusAufSeite()) setHalt(da && { ...da, ort: { zeile: 0, wort: 0 } });
}

/** Ob von `element` im Rollbereich etwas zu sehen ist */
function zuSehen(element: Element, bereich: Element): boolean {
  const [oben, unten] = [element.getBoundingClientRect(), bereich.getBoundingClientRect()];
  return oben.bottom > unten.top && oben.top < unten.bottom;
}

/** Der Halt und der Weg mit den Pfeilen. Ohne `text` (gesperrter Beleg, Bild) gibt es keinen */
export function useWortHalt(viewer: PdfViewer | null, text: ((seite: number) => Promise<PageText>) | null) {
  const [halt, setHalt] = useState<Halt | null>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const folgen = useRef(false);
  const gezeigt = useRef(0);

  // Der Halt steht auf der gezeigten Seite, bis der Fokus auf ihr steht: Dann führen ihn nur die Pfeile
  useEffect(() => {
    if (!viewer || !text) return;
    const ab = viewer.subscribe(({ page, pages }) => {
      if (pages === 0 || page === gezeigt.current) return;
      gezeigt.current = page;
      if (!fokusAufSeite()) void aufGezeigteSeite(text, gezeigt, setHalt);
    });
    return () => {
      gezeigt.current = 0;
      ab();
      setHalt(null);
    };
  }, [viewer, text]);

  useLayoutEffect(() => {
    if (!halt || !folgen.current) return;
    folgen.current = false;
    knopf.current?.focus();
  }, [halt]);

  async function gehe(taste: Pfeil) {
    if (!viewer || !text || !halt) return;
    const setze = (neu: Halt) => {
      folgen.current = true;
      setHalt(neu);
    };
    const ort = naechsterOrt(halt.zeilen, halt.ort, taste);
    if (ort) return setze({ ...halt, ort });
    // Am Rand weiter auf der nächsten Seite mit Wörtern. Wer währenddessen weitergeht, wird nicht zurückgeholt
    const start = knopf.current;
    const von = halt.zeilen[halt.ort.zeile]![halt.ort.wort]!;
    const alle = Array.from({ length: viewer.state().pages }, (_, nr) => nr + 1);
    for (const seite of vorwaerts(taste) ? alle.slice(halt.seite) : alle.slice(0, halt.seite - 1).toReversed()) {
      const da = await leseSeite(text, seite);
      if (start === null || start !== document.activeElement) return;
      if (da) return setze({ ...da, ort: betrete(da.zeilen, taste, von) });
    }
  }

  /**
   * Kommt der Fokus in den Rollbereich zurück, holt der Halt nach, was er nicht mitgemacht hat: Wer mit dem Rad weiterrollt,
   * solange der Fokus auf einem Wort steht, soll danach auf der gezeigten Seite weitermachen. Ist das Wort noch zu sehen, bleibt es
   */
  function holeNach(event: FocusEvent) {
    if (!text || gezeigt.current === 0 || halt?.seite === gezeigt.current || fokusAufSeite()) return;
    if (knopf.current && zuSehen(knopf.current, event.currentTarget)) return;
    void aufGezeigteSeite(text, gezeigt, setHalt);
  }

  /**
   * Tab aus dem Rollbereich der Seiten (er enthält den Halt) führt gleich auf das Wort. Sonst kämen zuerst die Nummern der
   * Fundstellen auf den Seiten davor, und die Ansicht spränge dorthin zurück
   */
  function betreteMitTab(event: KeyboardEvent) {
    if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    const start = event.target as Element;
    if (start === knopf.current || !start.contains(knopf.current)) return;
    event.preventDefault();
    knopf.current?.focus();
  }

  return { halt, knopf, gehe, holeNach, betreteMitTab };
}

const prozent = (teil: number, ganzes: number) => `${Math.round((teil / ganzes) * 100_000) / 1000}%`;

/**
 * Das gewählte Wort in der Ebene seiner Seite; zu sehen ist es nur mit Fokus. Für Screenreader eine Liste, von der nur der
 * gewählte Eintrag im Dokument steht: So reichen sie die Pfeiltasten durch und nennen „3 von 40“. `key`: Jedes Wort ist
 * ein neuer Knopf, sein Name wird mit dem Fokus vorgelesen. Der Zeiger geht hindurch, ein Klick trifft wie sonst die Textebene
 */
export function WortHalt({
  halt,
  knopf,
  gehe,
  onWort,
}: {
  halt: Halt;
  knopf: RefObject<HTMLButtonElement | null>;
  gehe: (taste: Pfeil) => void;
  onWort: WortKlick;
}) {
  useTastenkuerzel(WORT_GRUPPE, {});
  const fundstellen = useFundstellen();
  const { seite, blatt, zeilen, ort } = halt;
  const wort = zeilen[ort.zeile]![ort.wort]!;
  const davor = zeilen.slice(0, ort.zeile).reduce((summe, zeile) => summe + zeile.length, 0);
  const lage: CSSProperties = {
    left: prozent(wort.x, blatt.width),
    top: prozent(wort.y, blatt.height),
    width: prozent(wort.width, blatt.width),
    height: prozent(wort.height, blatt.height),
  };
  return (
    <div className="wort-ebene" role="listbox" aria-label={`Wort übernehmen, Seite ${seite}`}>
      <button
        key={`${ort.zeile}:${ort.wort}`}
        ref={knopf}
        type="button"
        role="option"
        className="wort-halt"
        style={lage}
        aria-label={wort.text}
        aria-selected
        aria-posinset={davor + ort.wort + 1}
        aria-setsize={zeilen.reduce((summe, zeile) => summe + zeile.length, 0)}
        // Wie ein Fokus auf einem Feld ohne Fundstelle: Hervorgehoben ist nur das gewählte Wort
        onFocus={() => fundstellen?.waehlen(null)}
        onClick={() => onWort(wort, seite)}
        onKeyDown={(event) => {
          if (!istPfeil(event.key) || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
          // Auch am ersten und letzten Wort: Sonst wechselten Pfeil links und rechts dort den Beleg
          event.preventDefault();
          void gehe(event.key);
        }}
      />
    </div>
  );
}
