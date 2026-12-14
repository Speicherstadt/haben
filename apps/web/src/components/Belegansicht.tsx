import type { PageText, Word } from "@speicherstadt/pdf/text-layer";
import { createPdfViewer, type PdfViewerSource } from "@speicherstadt/pdf/viewer";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ANSICHT_TEXTE, ansichtFehler, ansichtFehlerText, geduldig, seitenInfo } from "../lib/belegansicht.ts";
import { BILDBREITEN, SEITEN_HOECHSTENS, SUCHE_HOECHSTENS } from "../lib/belegseiten.ts";
import { SEITENANSICHT_GRUPPE } from "../lib/tastenkuerzel.ts";
import { useTastenkuerzel } from "../lib/use-tastenkuerzel.ts";
import { useWidthStep } from "../lib/use-width-step.ts";
import { getBelegSeiten, getBelegSeitentext, sucheImBeleg } from "../server/functions/belegseiten.ts";
import { FundBoxen, FundListe, FundSchalter } from "./Fundstellen.tsx";
import { Icon } from "./Icon.tsx";

/** Klick auf ein Wort der Textebene: das Wort mit seiner Lage auf der Seite in Punkt, und die Seite (ab 1) */
export type WortKlick = (wort: Word, seite: number) => void;

/** Was die Ansicht zeigt: die Seiten eines PDF-Belegs (Bilder, Text und Suche vom Server) oder ein Bild als eine Seite */
export type Belegquelle = { art: "pdf"; belegId: string } | { art: "bild"; src: string /** Alternativtext des Bildes */; alt: string };

type Groesse = { width: number; height: number };

/** Ein Bild als Dokument mit einer Seite: Seine Größe kennt erst der Browser */
async function bildInfo(src: string): Promise<{ pages: number; sizes: Groesse[] }> {
  const bild = new Image();
  bild.src = src;
  try {
    await bild.decode();
  } catch {
    throw ansichtFehler("bild");
  }
  // Ein Bild ohne eigene Größe (manches SVG) steht hochkant wie A4
  const sizes = bild.naturalWidth > 0 && bild.naturalHeight > 0 ? [{ width: bild.naturalWidth, height: bild.naturalHeight }] : [{ width: 595, height: 842 }];
  return { pages: 1, sizes };
}

const KEINE_TREFFER = { hits: [], truncated: false };

/**
 * Woher der Viewer Seiten, Text und Treffer holt. `gemessen` bekommt die Seitenzahl und Größen, sobald sie da sind: für
 * die Fundstellen in Punkt und den Hinweis auf weitere Seiten
 */
function quelleFuer(quelle: Belegquelle, gemessen: (info: { pages: number; sizes: Groesse[] }) => void, ende: AbortSignal, mitSuche: boolean): PdfViewerSource {
  if (quelle.art === "bild") {
    return {
      info: async () => {
        const info = await bildInfo(quelle.src);
        gemessen(info);
        return info;
      },
      imageUrl: () => quelle.src,
      imageWidths: BILDBREITEN.slice(-1),
    };
  }
  const { belegId } = quelle;
  const groessen: Groesse[] = [];
  return {
    info: async () => {
      const info = seitenInfo(await getBelegSeiten({ data: belegId }).catch(() => ({ ok: false as const, grund: "stoerung" as const })));
      groessen.splice(0, groessen.length, ...info.sizes);
      gemessen(info);
      return info;
    },
    imageUrl: (seite, breite) => `/api/belegseite/${belegId}/${seite}?breite=${breite}`,
    imageWidths: BILDBREITEN,
    // Eine Seite, die sich nicht lesen lässt, hat keine Wörter; ihr Bild zeigt der Viewer trotzdem
    text: async (seite): Promise<PageText> => {
      const text = await geduldig(() => getBelegSeitentext({ data: { id: belegId, seite } }), ende);
      return text ?? { ...(groessen[seite - 1] ?? { width: 595, height: 842 }), lines: [], truncated: false };
    },
    // Bei Auslastung fragt sie geduldig erneut; ein unlesbares PDF hat keine Treffer
    ...(mitSuche
      ? {
          search: async (text: string) =>
            text.trim() === ""
              ? KEINE_TREFFER
              : ((await geduldig(() => sucheImBeleg({ data: { id: belegId, text: text.slice(0, SUCHE_HOECHSTENS) } }), ende)) ?? KEINE_TREFFER),
        }
      : {}),
  };
}

/**
 * Leiste in schmaler Anordnung bis 480 px Breite der Ansicht, wie die Container-Query in viewer.css, die hier aus ist (#3008):
 * im Fenster der Belegliste und am Handy, nicht im großen Blatt hinter „Vergrößern“. Neben dem Formular immer. Eng, bis
 * 360 px, ist „Öffnen“ nur ein Symbol
 */
const leistenBreite = (px: number) => (px > 480 ? "breit" : px > 360 ? "schmal" : "eng");

/** Die Spalte neben dem Formular (PreviewLayout mit `file`), nicht das Blatt hinter „Vergrößern“ */
const imSpalte = (element: Element) => element.closest(".preview-pane-file") !== null;

/**
 * Der Viewer im Element; lebt so lange wie Beleg und Element. `onWort` darf sich ändern, ohne ihn neu zu bauen. `ebenen`
 * sind die Ebenen des Viewers je Seite (`pageOverlay`), in die die Fundstellen kommen
 */
function useViewer(quelle: Belegquelle, datei: string, onWort: WortKlick | undefined, schmal: boolean) {
  const flaeche = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<{ pages: number; sizes: Groesse[] } | null>(null);
  const [ebenen, setEbenen] = useState<ReadonlyMap<number, HTMLElement>>(new Map());
  const [leistenEnde, setLeistenEnde] = useState<HTMLElement | null>(null);
  const [unterLeiste, setUnterLeiste] = useState<HTMLElement | null>(null);
  const rueckruf = useRef(onWort);
  rueckruf.current = onWort;
  const schmalJetzt = useRef(schmal);
  schmalJetzt.current = schmal;
  const schluessel = quelle.art === "pdf" ? `pdf:${quelle.belegId}` : `bild:${quelle.src}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `schluessel` steht für die Quelle; neu gebaut wird nur für einen anderen Beleg
  useEffect(() => {
    const element = flaeche.current;
    if (!element) return;
    const ende = new AbortController();
    // Neben dem Formular die kurze Leiste: Seiten, Zoom und Drehen. Suche und Drucken hat das Blatt hinter „Vergrößern“
    // und am Handy. Herunterladen steht im Seitenkopf (DESIGN.md), „Öffnen“ am Ende der Leiste; die Karte eines Belegs ohne
    // Vorschau (Passwort, beschädigt) bietet die Datei trotzdem an
    const spalte = imSpalte(element);
    const neu = createPdfViewer(element, {
      source: quelleFuer(quelle, setInfo, ende.signal, !spalte),
      labels: quelle.art === "bild" ? { ...ANSICHT_TEXTE, pageImage: () => quelle.alt } : ANSICHT_TEXTE,
      print: !spalte,
      download: { url: `${datei}?download`, toolbar: false },
      maxPages: SEITEN_HOECHSTENS,
      narrow: spalte || schmalJetzt.current,
      describeError: ansichtFehlerText,
      onError: (fehler) => console.warn("Belegansicht:", fehler),
      // Ein Klick, der eine Markierung beendet, meldet der Viewer nicht: Wer markiert, wollte kein Wort übernehmen
      onWordClick: (wort, seite) => rueckruf.current?.(wort, seite),
      toolbarEnd: (gruppe) => {
        setLeistenEnde(gruppe);
        return () => setLeistenEnde((alt) => (alt === gruppe ? null : alt));
      },
      belowToolbar: (zeile) => {
        setUnterLeiste(zeile);
        return () => setUnterLeiste((alt) => (alt === zeile ? null : alt));
      },
      pageOverlay: (seite, ebene) => {
        setEbenen((alt) => new Map(alt).set(seite, ebene));
        return () =>
          setEbenen((alt) => {
            if (alt.get(seite) !== ebene) return alt;
            const rest = new Map(alt);
            rest.delete(seite);
            return rest;
          });
      },
    });
    return () => {
      ende.abort();
      neu.destroy();
      setInfo(null);
      setEbenen(new Map());
      setLeistenEnde(null);
      setUnterLeiste(null);
    };
  }, [schluessel]);
  // Die Breite der Ansicht ändert sich ohne neuen Viewer: dann nur die Klasse an seinem Element
  useLayoutEffect(() => {
    const element = flaeche.current;
    element?.querySelector(".pdf-viewer")?.classList.toggle("pdf-viewer-narrow", schmal || imSpalte(element));
  }, [schmal]);
  return { flaeche, info, ebenen, leistenEnde, unterLeiste };
}

/**
 * Am Ende der Leiste des Viewers (`toolbarEnd`): das Auge der Fundstellen und „Öffnen“ im eigenen Tab. Eng (Ansicht bis
 * 360 px) nur das Symbol mit dem Namen, damit die Leiste eines Belegs mit einer Seite in einer Zeile bleibt
 */
export function LeistenEnde({ oeffnen, eng }: { oeffnen: string; eng: boolean }) {
  return (
    <>
      <FundSchalter />
      {eng ? (
        <a className="btn btn-sm btn-ghost btn-icon" href={oeffnen} target="_blank" rel="noreferrer" aria-label="Öffnen" title="Öffnen">
          <Icon name="external" size={16} />
        </a>
      ) : (
        <a className="btn btn-sm btn-ghost" href={oeffnen} target="_blank" rel="noreferrer">
          <Icon name="external" size={16} />
          Öffnen
        </a>
      )}
    </>
  );
}

/**
 * Vorschau eines Belegs mit dem Viewer aus @speicherstadt/pdf (#2155): Seiten als Bilder vom Server mit unsichtbarem Text
 * zum Markieren, Kopieren und Anklicken (`onWort`), Seite, Zoom (auch mit Gesten), ganze Seite und Drehen; im Blatt dazu
 * Suche im Text und Drucken. Ein Bildbeleg ist ein Dokument mit einer Seite, ohne Text. Der Schalter der Fundstellen
 * und „Öffnen“ im eigenen Tab stehen am Ende seiner Leiste (`toolbarEnd`), `wahl` darunter über den Seiten (`belowToolbar`); die nummerierten Boxen der
 * Fundstellen liegen in seiner Ebene je Seite (DESIGN.md, „Seitenansicht des Belegs“).
 */
export function Belegansicht({
  quelle,
  oeffnen,
  onWort,
  wahl,
}: {
  quelle: Belegquelle;
  /** Adresse der Originaldatei, für „Öffnen“ im eigenen Tab */
  oeffnen: string;
  onWort?: WortKlick;
  /** Zeile unter der Leiste über den Seiten, etwa die Wahl des Feldes für ein angeklicktes Wort */
  wahl?: ReactNode;
}) {
  useTastenkuerzel(SEITENANSICHT_GRUPPE, {});
  const { ref, step } = useWidthStep(leistenBreite);
  const { flaeche, info, ebenen, leistenEnde, unterLeiste } = useViewer(quelle, oeffnen, onWort, step === "schmal" || step === "eng");
  const mehr = info && info.pages > SEITEN_HOECHSTENS ? info.pages : null;
  return (
    <div className={step === "eng" ? "beleg-ansicht beleg-ansicht-eng" : "beleg-ansicht"} ref={ref}>
      <div ref={flaeche} className="beleg-ansicht-flaeche" />
      {mehr && (
        <p className="beleg-ansicht-mehr small muted">
          Die Vorschau zeigt die ersten {SEITEN_HOECHSTENS} von {mehr} Seiten.{" "}
          <a href={oeffnen} target="_blank" rel="noreferrer">
            Ganze Datei öffnen
          </a>
        </p>
      )}
      {/* Am Ende der Leiste des Viewers: das Auge der Fundstellen und „Öffnen“ im eigenen Tab */}
      {leistenEnde && createPortal(<LeistenEnde oeffnen={oeffnen} eng={step === "eng"} />, leistenEnde)}
      {/* Zwischen Leiste und Seiten, wie die Wahl „Wort übernehmen in“ auf der Belegseite */}
      {unterLeiste && wahl && createPortal(<div className="beleg-ansicht-wahl">{wahl}</div>, unterLeiste)}
      {/* Die Boxen der Fundstellen in der Ebene jeder Seite: Sie drehen und zoomen mit ihr */}
      {[...ebenen].map(([seite, ebene]) => createPortal(<FundBoxen seite={seite} />, ebene, `fund-${seite}`))}
      <FundListe />
    </div>
  );
}
