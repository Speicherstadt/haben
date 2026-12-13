import type { Word } from "@speicherstadt/pdf";
import { createPdfViewer, type PdfViewer, type PdfViewerSource } from "@speicherstadt/pdf/viewer";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BILDBREITEN, geduldig, geklicktesWort, SEITEN_HOECHSTENS, type Seitengroesse } from "../lib/belegseiten.ts";
import { alsInfo, bildInfo, fehlerKarte, fundMarke, SEITEN_WOERTER, seitenFehler } from "../lib/seitenansicht.ts";
import { SEITENANSICHT_GRUPPE } from "../lib/tastenkuerzel.ts";
import { useTastenkuerzel } from "../lib/use-tastenkuerzel.ts";
import { useWidthStep } from "../lib/use-width-step.ts";
import { getBelegSeiten, getBelegSeitentext, sucheImBeleg } from "../server/functions/belegseiten.ts";
import { FundBoxen, FundListe, FundSchalter } from "./Fundstellen.tsx";
import { Icon } from "./Icon.tsx";

/** Klick auf ein Wort der Textebene: das Wort mit seiner Lage auf der Seite in Punkt, und die Seite (ab 1) */
export type WortKlick = (wort: Word, seite: number) => void;

/** Was die Ansicht zeigt: die Seiten eines PDF-Belegs (Bilder, Text und Suche vom Server) oder ein Bild als eine Seite */
export type Seitenquelle = { art: "pdf"; belegId: string } | { art: "bild"; src: string /** Alternativtext des Bildes */; alt: string };

interface Angaben {
  seiten: number;
  groessen: Seitengroesse[];
}

/** Seiten, Text und Treffer eines PDF-Belegs über die Routen von Haben; bei Auslastung fragt sie geduldig erneut */
function pdfQuelle(belegId: string, signal: AbortSignal, gelesen: (angaben: Angaben) => void): PdfViewerSource {
  return {
    info: async () => {
      const angaben = await getBelegSeiten({ data: belegId });
      if (!angaben.ok) throw seitenFehler(angaben.grund);
      if (!signal.aborted) gelesen(angaben);
      return alsInfo(angaben.seiten, angaben.groessen);
    },
    imageUrl: (seite, breite) => `/api/belegseite/${belegId}/${seite}?breite=${breite}`,
    imageWidths: BILDBREITEN,
    text: async (seite) => {
      const text = await geduldig(() => getBelegSeitentext({ data: { id: belegId, seite } }), signal);
      if (!text) throw seitenFehler("unlesbar");
      return text;
    },
    search: async (text) => (await geduldig(() => sucheImBeleg({ data: { id: belegId, text } }), signal)) ?? { hits: [], truncated: false },
  };
}

/** Ein Bild als eine Seite: Seine Größe kennt erst der Browser, Text und Suche hat es nicht */
function bildQuelle(src: string): PdfViewerSource {
  return {
    info: () =>
      new Promise((fertig, fehler) => {
        const bild = new Image();
        bild.onload = () => fertig(bildInfo(bild.naturalWidth, bild.naturalHeight));
        bild.onerror = () => fehler(seitenFehler("bild"));
        bild.src = src;
      }),
    imageUrl: () => src,
    imageWidths: [BILDBREITEN[0]],
  };
}

/** Bis 480 px (30rem, die Grenze in viewer.css) steht die Leiste kurz */
const leistenBreite = (px: number) => (px < 480 ? "schmal" : "breit");

/** Wo Haben im Viewer Eigenes einhängt: Leiste, unter der Leiste, unter den Seiten, und die Blätter der Seiten */
interface Einbau {
  viewer: PdfViewer;
  leiste: HTMLElement;
  unterLeiste: HTMLElement;
  unterSeiten: HTMLElement;
  stapel: HTMLElement;
}

/** Erzeugt ein Element mit Klasse und hängt es an `wo` an (oder vor `vor`) */
function einschub(wo: Element, klasse: string, vor: Element | null = null): HTMLElement {
  const element = wo.ownerDocument.createElement("div");
  element.className = klasse;
  wo.insertBefore(element, vor);
  return element;
}

/**
 * Die Blätter der Seiten nach Nummer. Der Viewer baut sie, sobald die Seitenzahl da ist, und nach „Erneut versuchen“ neu;
 * die Fundstellen hängen darin und drehen und zoomen so mit.
 */
function useBlaetter(stapel: HTMLElement | null): Map<number, HTMLElement> {
  const [blaetter, setBlaetter] = useState(new Map<number, HTMLElement>());
  useEffect(() => {
    if (!stapel) return;
    const lesen = () =>
      setBlaetter(
        new Map(
          Array.from(stapel.querySelectorAll<HTMLElement>(":scope > .pdf-viewer-page"), (seite) => [
            Number(seite.dataset.page),
            seite.querySelector<HTMLElement>(".pdf-viewer-sheet")!,
          ]),
        ),
      );
    lesen();
    const beobachter = new MutationObserver(lesen);
    beobachter.observe(stapel, { childList: true });
    return () => beobachter.disconnect();
  }, [stapel]);
  return blaetter;
}

/**
 * Baut den Viewer in `halter` und gibt die Stellen zum Einhängen zurück, die Angaben zu den Seiten eines PDF-Belegs und ob
 * der Viewer statt der Seiten einen Fehler zeigt. Neu gebaut wird nur bei anderer Quelle.
 */
function useViewer(halter: RefObject<HTMLDivElement | null>, quelle: Seitenquelle, onWort: WortKlick | undefined) {
  const [einbau, setEinbau] = useState<Einbau | null>(null);
  const [angaben, setAngaben] = useState<Angaben | null>(null);
  // Der Viewer zeigt statt der Seiten den Grund; „Datei öffnen“ steht darunter, bis ein neuer Versuch gelingt
  const [gescheitert, setGescheitert] = useState(false);
  const wortKlick = useRef(onWort);
  wortKlick.current = onWort;
  const belegId = quelle.art === "pdf" ? quelle.belegId : null;
  const bildSrc = quelle.art === "bild" ? quelle.src : undefined;
  const bildAlt = quelle.art === "bild" ? quelle.alt : undefined;

  useEffect(() => {
    const element = halter.current;
    if (!element) return;
    const abbruch = new AbortController();
    const viewer = createPdfViewer(element, {
      source: belegId
        ? pdfQuelle(belegId, abbruch.signal, (neu) => {
            setAngaben(neu);
            setGescheitert(false);
          })
        : bildQuelle(bildSrc ?? ""),
      labels: bildAlt ? { ...SEITEN_WOERTER, pageImage: () => bildAlt } : SEITEN_WOERTER,
      maxPages: SEITEN_HOECHSTENS,
      describeError: (fehler) => {
        if (!abbruch.signal.aborted) setGescheitert(true);
        return fehlerKarte(fehler);
      },
      onWordClick: (wort, seite) => {
        if (geklicktesWort(wort, window.getSelection())) wortKlick.current?.(wort, seite);
      },
    });
    const wurzel = element.querySelector(".pdf-viewer")!;
    const flaeche = wurzel.querySelector(".pdf-viewer-area")!;
    setEinbau({
      viewer,
      leiste: einschub(wurzel.querySelector(".pdf-viewer-toolbar")!, "pdf-viewer-group seiten-eigen"),
      unterLeiste: einschub(wurzel, "seiten-wahl", flaeche),
      unterSeiten: einschub(flaeche, "seiten-nach"),
      stapel: flaeche.querySelector<HTMLElement>(".pdf-viewer-pages")!,
    });
    return () => {
      abbruch.abort();
      viewer.destroy();
      setEinbau(null);
      setAngaben(null);
      setGescheitert(false);
    };
  }, [halter, belegId, bildSrc, bildAlt]);
  return { einbau, angaben, gescheitert };
}

/** Unter den Seiten: der Weg zur Datei, wenn sie sich nicht zeigen lässt, der Hinweis auf weitere Seiten, die Fundstellen */
function UnterDenSeiten({ einbau, angaben, gescheitert, oeffnen }: { einbau: Einbau; angaben: Angaben | null; gescheitert: boolean; oeffnen: string }) {
  const zeigen = (seite: number, box: Parameters<typeof fundMarke>[1]) => {
    const groesse = angaben?.groessen[seite - 1];
    if (groesse) einbau.viewer.show(fundMarke(seite, box, groesse));
  };
  return createPortal(
    <>
      {gescheitert && (
        <p className="seiten-mehr">
          <a className="btn" href={oeffnen} target="_blank" rel="noreferrer">
            <Icon name="external" size={16} />
            Datei öffnen
          </a>
        </p>
      )}
      {angaben && angaben.seiten > angaben.groessen.length && (
        <p className="seiten-mehr small muted">
          Die Vorschau zeigt die ersten {angaben.groessen.length} von {angaben.seiten} Seiten.{" "}
          <a href={oeffnen} target="_blank" rel="noreferrer">
            Ganze Datei öffnen
          </a>
        </p>
      )}
      <FundListe zeigen={(f) => zeigen(f.seite, f.box)} />
    </>,
    einbau.unterSeiten,
  );
}

/**
 * Vorschau eines Belegs im Stil von Haben statt der PDF-Anzeige des Browsers (#2155), mit dem Viewer aus
 * @speicherstadt/pdf: Leiste mit Seite, Zoom, ganzer Seite, Drehen, Suche und Drucken, darunter die Seiten als Bilder vom
 * Server mit unsichtbarem Text zum Markieren und Kopieren. `onWort` meldet ein angeklicktes Wort mit seiner Lage. Ein
 * Bildbeleg steht als eine Seite in derselben Ansicht, ohne Text und Suche. Herunterladen steht im Seitenkopf, nicht hier
 * (DESIGN.md, „Gespeichertes PDF“). Haben hängt ein: den Schalter der Fundstellen und „Öffnen“ in die Leiste, `wahl` unter
 * die Leiste, die Boxen der Fundstellen in die Blätter und `UnterDenSeiten` (DESIGN.md, „Seitenansicht des Belegs“).
 */
export function Seitenansicht({
  quelle,
  oeffnen,
  onWort,
  wahl,
}: {
  quelle: Seitenquelle;
  /** Adresse der Originaldatei */
  oeffnen: string;
  onWort?: WortKlick;
  /** Zeile unter der Leiste, etwa die Wahl des Feldes für ein angeklicktes Wort */
  wahl?: ReactNode;
}) {
  useTastenkuerzel(SEITENANSICHT_GRUPPE, {});
  const halter = useRef<HTMLDivElement>(null);
  const breite = useWidthStep(leistenBreite, "schmal");
  const messen = breite.ref;
  const setzen = useCallback(
    (element: HTMLDivElement | null) => {
      halter.current = element;
      messen(element);
    },
    [messen],
  );
  const { einbau, angaben, gescheitert } = useViewer(halter, quelle, onWort);
  const blaetter = useBlaetter(einbau?.stapel ?? null);
  return (
    <div className="seitenansicht" ref={setzen} data-breite={breite.step}>
      {einbau && (
        <>
          {createPortal(
            <>
              <FundSchalter />
              <a className="pdf-viewer-button" href={oeffnen} target="_blank" rel="noreferrer" title="Original im eigenen Tab öffnen">
                <Icon name="external" size={16} />
                <span className="seiten-knopftext">Öffnen</span>
              </a>
            </>,
            einbau.leiste,
          )}
          {wahl && createPortal(wahl, einbau.unterLeiste)}
          {[...blaetter].map(([nr, blatt]) => createPortal(<FundBoxen seite={nr} />, blatt, String(nr)))}
          <UnterDenSeiten einbau={einbau} angaben={angaben} gescheitert={gescheitert} oeffnen={oeffnen} />
        </>
      )}
    </div>
  );
}
