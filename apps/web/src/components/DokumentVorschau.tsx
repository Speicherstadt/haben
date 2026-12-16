import { type ReactNode, useEffect, useRef, useState } from "react";
import { naechster } from "../lib/dokument-vorschau.ts";
import { Icon } from "./Icon.tsx";
import { PreviewDialog } from "./PreviewDialog.tsx";

/** Erste Seite links in der Zeile; der Knopf steht neben dem Zeilenlink und öffnet das Fenster (#2253) */
export function VorschauKnopf({ bild, name, onOeffnen }: { bild: string | null; name: string; onOeffnen: (knopf: HTMLButtonElement) => void }) {
  const [fehler, setFehler] = useState(false);
  // Der Fehler kann vor dem Laden des Skripts passiert sein, dann meldet ihn nur der Zustand des Bildes
  const pruefen = (bild: HTMLImageElement | null) => {
    // decode() scheitert nur bei einem kaputten Bild; ein noch nicht geladenes („lazy“) wartet es ab
    if (bild?.complete && bild.naturalWidth === 0) bild.decode().catch(() => setFehler(true));
  };
  return (
    <button type="button" className="vorschau-knopf" aria-haspopup="dialog" aria-label={`Vorschau von ${name}`} onClick={(e) => onOeffnen(e.currentTarget)}>
      {bild && !fehler ? (
        <img ref={pruefen} src={bild} alt="" loading="lazy" decoding="async" onError={() => setFehler(true)} />
      ) : (
        <Icon name="receipt" size={20} />
      )}
    </button>
  );
}

/**
 * Welcher Eintrag im Fenster steht; beim Schließen geht der Fokus zum Vorschaubild zurück, das es geöffnet hat. Fällt er
 * aus der Liste (`ids`), etwa durch „Zurück“ im Browser, ist das Fenster zu und kommt nicht von selbst wieder.
 */
export function useVorschauFenster(ids: string[]) {
  const [zustand, setZustand] = useState<{ id: string; lauf: number } | null>(null);
  if (zustand !== null && !ids.includes(zustand.id)) setZustand(null);
  const ausloeser = useRef<HTMLButtonElement | null>(null);
  // Jedes Öffnen bekommt einen neuen Dialog, wie in DocumentPreview: Der alte fährt vielleicht noch hinaus
  const zaehler = useRef(0);
  const lauf = zustand?.lauf ?? 0;
  return {
    offen: zustand?.id ?? null,
    lauf,
    oeffnen: (id: string, knopf: HTMLButtonElement) => {
      ausloeser.current = knopf;
      setZustand({ id, lauf: ++zaehler.current });
    },
    zeigen: (id: string) => setZustand((akt) => (akt ? { ...akt, id } : null)),
    fokusZurueck: () => ausloeser.current?.focus(),
    schliessen: () => setZustand((akt) => (akt?.lauf === lauf ? null : akt)),
  };
}

/**
 * Lädt die Angaben zum gezeigten Eintrag; solange sie fehlen null, nie die eines anderen Eintrags. `zeile` ist die Zeile
 * der Liste als Text: Ändert sie sich (etwa nach der KI-Auslesung), lädt der Hook neu und zeigt bis dahin das Bisherige.
 */
export function useVorschauDaten<T>(id: string, laden: (id: string) => Promise<T>, zeile: string): { daten: T | null; fehler: boolean } {
  const [stand, setStand] = useState<{ id: string; daten: T | null; fehler: boolean } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `zeile` löst die neue Anfrage aus, gelesen wird sie nicht
  useEffect(() => {
    let gilt = true;
    laden(id).then(
      (daten) => gilt && setStand({ id, daten, fehler: false }),
      () => gilt && setStand({ id, daten: null, fehler: true }),
    );
    return () => {
      gilt = false;
    };
  }, [id, laden, zeile]);
  return stand?.id === id ? stand : { daten: null, fehler: false };
}

/** Fenster über der Liste: links das Dokument, rechts die Angaben. Es zeigt nur an (#2253) */
export function DokumentFenster({
  fenster,
  ids,
  id,
  titel,
  dokument,
  weiterText,
  children,
}: {
  fenster: ReturnType<typeof useVorschauFenster>;
  /** Einträge in der Reihenfolge der gefilterten und sortierten Liste */
  ids: string[];
  id: string;
  titel: string;
  /** Beleg oder PDF in der Vorschau, die auch die Detailseite nutzt */
  dokument: ReactNode;
  weiterText: string;
  children: ReactNode;
}) {
  const weiter = naechster(ids, id);
  return (
    <PreviewDialog
      key={fenster.lauf}
      label={titel}
      caption={`${ids.indexOf(id) + 1} von ${ids.length}`}
      onClosing={fenster.fokusZurueck}
      onDismissed={() => {}}
      onClose={fenster.schliessen}
      designPanel={null}
      designOpen={false}
      onToggleDesign={() => {}}
    >
      <div className="dokument-fenster">
        {dokument}
        <div className="stack">
          <button type="button" className="btn" disabled={!weiter} onClick={() => weiter && fenster.zeigen(weiter)}>
            {weiterText}
          </button>
          {children}
        </div>
      </div>
    </PreviewDialog>
  );
}
