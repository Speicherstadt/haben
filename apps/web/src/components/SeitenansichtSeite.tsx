import { createTextLayer, type Word } from "@speicherstadt/pdf/text-layer";
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import {
  anzeigebreite,
  type ArchivSeitenquelle,
  BILDBREITEN,
  bildquellen,
  type Drehung,
  geklicktesWort,
  ladeVorschaudaten,
  liegtQuer,
  seitenbildUrl,
  type Seitengroesse,
  seitenverhaeltnis,
} from "../lib/belegseiten.ts";
import { getBelegSeitentext } from "../server/functions/belegseiten.ts";
import { FundBoxen } from "./Fundstellen.tsx";

/** Klick auf ein Wort der Textebene: das Wort mit seiner Lage auf der Seite in Punkt, und die Seite (ab 1) */
export type WortKlick = (wort: Word, seite: number) => void;

/** Was jede Seite von der Ansicht braucht */
export interface Seitenrahmen {
  /** Der Rollbereich: Seiten laden erst, wenn sie in seine Nähe kommen */
  rollen: RefObject<HTMLElement | null>;
  drehung: Drehung;
  /** Breite einer aufrechten Seite in CSS-Pixeln beim jetzigen Zoom, sobald gemessen */
  breite: number | null;
}

/** `nah`: Das Element ist bis auf eine Höhe des Rollbereichs herangekommen. `war`: Es war das schon einmal */
function useNah(element: RefObject<HTMLElement | null>, rollen: RefObject<HTMLElement | null>): { nah: boolean; war: boolean } {
  const [stand, setStand] = useState({ nah: false, war: false });
  useEffect(() => {
    if (!element.current) return;
    const beobachter = new IntersectionObserver(
      (eintraege) => {
        const nah = eintraege.at(-1)!.isIntersecting;
        setStand((bisher) => (bisher.nah === nah ? bisher : { nah, war: bisher.war || nah }));
      },
      { root: rollen.current, rootMargin: "100% 0px" },
    );
    beobachter.observe(element.current);
    return () => beobachter.disconnect();
  }, [element, rollen]);
  return stand;
}

/**
 * Das Blatt in seiner Fläche: Gedreht wird nur die Ansicht (CSS), die Fläche außen hat dann das umgekehrte Verhältnis.
 * Bild und Textebene liegen im Blatt und drehen mit. Ohne bekannte Größe (Bild vor dem Laden) fließt das Blatt mit
 * seinem Inhalt.
 */
function Blatt({
  nr,
  groesse,
  drehung,
  aussen,
  blatt,
  children,
}: {
  nr: number;
  groesse: Seitengroesse | null;
  drehung: Drehung;
  aussen: RefObject<HTMLDivElement | null>;
  blatt?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  if (!groesse) {
    return (
      <div ref={aussen} className="seite seite-fliessend" data-seite={nr}>
        <div ref={blatt} className="seite-blatt">
          {children}
        </div>
      </div>
    );
  }
  const aufrecht = groesse.breite / groesse.hoehe;
  const innen: CSSProperties = {
    aspectRatio: aufrecht,
    // Quer ist das Blatt so breit wie die Fläche hoch
    width: liegtQuer(drehung) ? `${aufrecht * 100}%` : "100%",
    transform: `translate(-50%, -50%) rotate(${drehung}deg)`,
  };
  return (
    <div ref={aussen} className="seite" data-seite={nr} style={{ aspectRatio: seitenverhaeltnis(groesse, drehung) }}>
      <div ref={blatt} className="seite-blatt" style={innen}>
        {children}
      </div>
    </div>
  );
}

/** Nur nahe Seiten fragen nach Text. Ist die Warteschlange voll, wächst die Pause bis auf acht Sekunden. */
function useSeitentext(belegId: string, nr: number, nah: boolean, archiv?: ArchivSeitenquelle) {
  const [text, setText] = useState<Exclude<Awaited<ReturnType<typeof getBelegSeitentext>>, "ausgelastet">>();
  useEffect(() => {
    if (!nah || text !== undefined) return;
    return ladeVorschaudaten(() => getBelegSeitentext({ data: { id: belegId, seite: nr, archiv } }), setText);
  }, [archiv, belegId, nr, nah, text]);
  return text;
}

/** Wörter über dem Seitenbild: markieren, kopieren, anklicken. Eine Seite ohne Text (Scan) bekommt keine Ebene */
function useTextebene(blatt: RefObject<HTMLDivElement | null>, text: ReturnType<typeof useSeitentext>, nr: number, onWort: WortKlick | undefined) {
  const rueckruf = useRef(onWort);
  rueckruf.current = onWort;
  useEffect(() => {
    if (!text?.lines.length || !blatt.current) return;
    const schicht = createTextLayer(text);
    schicht.element.addEventListener("click", (ereignis) => {
      const wort = geklicktesWort(schicht.wordAt(ereignis.target), window.getSelection());
      if (wort) rueckruf.current?.(wort, nr);
    });
    blatt.current.append(schicht.element);
    return () => schicht.element.remove();
  }, [blatt, text, nr]);
}

/** Eine Seite eines PDF-Belegs: Bild in der Breite, die Anzeige und Zoom brauchen, darüber die Textebene */
export function PdfSeite({
  belegId,
  archiv,
  nr,
  groesse,
  rahmen,
  onWort,
}: {
  belegId: string;
  archiv?: ArchivSeitenquelle;
  nr: number;
  groesse: Seitengroesse;
  rahmen: Seitenrahmen;
  onWort?: WortKlick;
}) {
  const aussen = useRef<HTMLDivElement>(null);
  const blatt = useRef<HTMLDivElement>(null);
  const { nah, war } = useNah(aussen, rahmen.rollen);
  const [fehler, setFehler] = useState(false);
  const text = useSeitentext(belegId, nr, nah && !fehler, archiv);
  useTextebene(blatt, fehler ? null : text, nr, onWort);
  // Der Browser wählt danach die Bildbreite
  const breite = anzeigebreite(rahmen.breite ?? BILDBREITEN[0], groesse, rahmen.drehung);
  // Zoom und Fenster folgt das Bild nur in der Nähe des Sichtbaren: Sonst lüde ein Zoomschritt jede schon gezeigte Seite
  // eines langen PDF neu, und die sichtbaren warteten dahinter
  const [bildbreite, setBildbreite] = useState(breite);
  if (nah && bildbreite !== breite) setBildbreite(breite);
  return (
    // Der Hinweis steht aufrecht, auch wenn die Ansicht gedreht ist
    <Blatt nr={nr} groesse={groesse} drehung={fehler ? 0 : rahmen.drehung} aussen={aussen} blatt={blatt}>
      {fehler ? (
        <div className="seite-hinweis">
          <span>Seite {nr} lässt sich nicht darstellen.</span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              rahmen.rollen.current?.focus({ preventScroll: true });
              setFehler(false);
            }}
          >
            Erneut versuchen
          </button>
        </div>
      ) : (
        <>
          {war && (
            <img
              src={seitenbildUrl(belegId, nr, BILDBREITEN[1], archiv)}
              srcSet={bildquellen(belegId, nr, archiv)}
              sizes={`${bildbreite}px`}
              alt={`Seite ${nr}`}
              decoding="async"
              draggable={false}
              onError={() => setFehler(true)}
            />
          )}
          {/* Auch vor dem Bild: Das Blatt hat seine Größe schon, so rollt ein Klick am Feld auch zu einer fernen Seite */}
          <FundBoxen seite={nr} />
        </>
      )}
    </Blatt>
  );
}

/** Null bei einem Bild ohne eigene Größe (manches SVG): Es bleibt in voller Breite stehen */
const bildgroesse = (bild: HTMLImageElement): Seitengroesse | null =>
  bild.naturalWidth > 0 && bild.naturalHeight > 0 ? { breite: bild.naturalWidth, hoehe: bild.naturalHeight } : null;

/** Ein Bildbeleg als ein Blatt. Seine Größe kennt erst der Browser; bis dahin steht das Bild ungedreht in voller Breite */
export function BildSeite({ src, alt, rahmen }: { src: string; alt: string; rahmen: Seitenrahmen }) {
  const aussen = useRef<HTMLDivElement>(null);
  const bild = useRef<HTMLImageElement>(null);
  const [groesse, setGroesse] = useState<Seitengroesse | null>(null);
  const [fehler, setFehler] = useState(false);
  // Geladen oder gescheitert sein kann das Bild schon vor dem Hydrieren; dann kommt kein Ereignis mehr
  useEffect(() => {
    const element = bild.current;
    if (!element?.complete) return;
    if (element.naturalWidth > 0) setGroesse(bildgroesse(element));
    else element.decode().catch(() => setFehler(true));
  }, []);
  return (
    // Der Hinweis steht aufrecht, auch wenn die Ansicht gedreht ist
    <Blatt nr={1} groesse={fehler ? null : groesse} drehung={rahmen.drehung} aussen={aussen}>
      {fehler ? (
        <p className="seite-hinweis">Das Bild lässt sich nicht darstellen.</p>
      ) : (
        <img
          ref={bild}
          src={src}
          alt={alt}
          decoding="async"
          draggable={false}
          onLoad={(e) => setGroesse(bildgroesse(e.currentTarget))}
          onError={() => setFehler(true)}
        />
      )}
    </Blatt>
  );
}
