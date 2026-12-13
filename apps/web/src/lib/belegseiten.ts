/*
 * Seitenvorschau eines Belegs (#2155): was Server und Browser gemeinsam brauchen. Zoom, Drehen, Seitensprung und Suche
 * rechnet der Viewer aus @speicherstadt/pdf.
 */

/** So viele Seiten zeigt die Vorschau; den Rest erreicht man über die Datei */
export const SEITEN_HOECHSTENS = 50;
/** Breiten der Seitenbilder in Pixeln. Der Browser wählt nach Anzeige und Zoom (`srcset`), andere Breiten gibt es nicht */
export const BILDBREITEN = [600, 1000, 1600, 2400] as const;
/** Länger nimmt der Leser des Bausteins keinen Suchtext an */
export const SUCHTEXT_HOECHSTENS = 256;

/** Die nächste angebotene Breite ab der gewünschten, höchstens die größte */
export const bildbreite = (gewuenscht: number): number => BILDBREITEN.find((breite) => breite >= gewuenscht) ?? BILDBREITEN[BILDBREITEN.length - 1]!;

/**
 * Warum es keine Vorschau gibt: `unlesbar` (beschädigt oder kein PDF), `passwort`, `aufwand` (zu groß, zu lange oder
 * zu viel Speicher) und `stoerung` (der Prozess ließ sich nicht starten oder brach ab; ein neuer Versuch kann gelingen)
 */
export type SeitenGrund = "unlesbar" | "passwort" | "aufwand" | "stoerung" | "ausgelastet";

export interface Seitengroesse {
  /** In Punkt (1/72 Zoll) */
  breite: number;
  hoehe: number;
}

export type SeitenAngaben = { ok: true; seiten: number /** Höchstens SEITEN_HOECHSTENS */; groessen: Seitengroesse[] } | { ok: false; grund: SeitenGrund };

export const SEITEN_MELDUNG: Record<SeitenGrund, string> = {
  unlesbar: "Die Datei lässt sich nicht als PDF lesen. Sie ist beschädigt oder kein PDF.",
  passwort: "Das PDF ist mit einem Passwort geschützt. Die Vorschau kann es nicht öffnen.",
  aufwand: "Das PDF ist für die Vorschau zu groß oder zu aufwendig.",
  stoerung: "Die Vorschau ließ sich nicht erzeugen.",
  ausgelastet: "Die Vorschau ist gerade ausgelastet.",
};

/** Nach einer Störung oder Auslastung hilft ein neuer Versuch, bei allem anderen liegt es an der Datei */
export const neuerVersuchHilft = (grund: SeitenGrund): boolean => grund === "stoerung" || grund === "ausgelastet";

/** Das Wort, das ein Klick in die Textebene meint: keines, wenn dabei Text markiert wurde. Wer markiert, wollte nicht klicken */
export const geklicktesWort = <W>(wort: W | null, auswahl: { isCollapsed: boolean } | null): W | null => (auswahl?.isCollapsed === false ? null : wort);

/**
 * Fragt erneut, solange der Server „ausgelastet“ meldet; die Pause wächst von einer halben bis auf acht Sekunden. Endet
 * `signal`, wird nicht mehr gefragt, und das Versprechen bleibt mit dem Grund des Abbruchs abgelehnt.
 */
export function geduldig<T>(laden: () => Promise<T | "ausgelastet">, signal: AbortSignal): Promise<T> {
  return new Promise((fertig, fehler) => {
    let pause = 500;
    let timer: ReturnType<typeof setTimeout> | undefined;
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        fehler(signal.reason);
      },
      { once: true },
    );
    const versuch = () => {
      if (signal.aborted) return;
      laden().then((antwort) => {
        if (signal.aborted) return;
        if (antwort !== "ausgelastet") return fertig(antwort);
        timer = setTimeout(versuch, pause);
        pause = Math.min(8000, pause * 2);
      }, fehler);
    };
    versuch();
  });
}

/** Lädt Text oder Fundstellen nach, wenn die Vorschau wieder Platz hat; ein Fehler gilt als null. Beim Verlassen endet auch ein wartender Versuch. */
export function ladeVorschaudaten<T extends object>(laden: () => Promise<T | null | "ausgelastet">, fertig: (wert: T | null) => void): () => void {
  const abbruch = new AbortController();
  geduldig(laden, abbruch.signal).then(fertig, () => {
    if (!abbruch.signal.aborted) fertig(null);
  });
  return () => abbruch.abort();
}
