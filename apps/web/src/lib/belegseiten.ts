/*
 * Seitenvorschau eines Belegs (#2155): was Server und Browser gemeinsam brauchen, und die Rechnungen der Ansicht (Zoom,
 * Drehen, aktuelle Seite) ohne DOM.
 */

/** So viele Seiten zeigt die Vorschau; für den Rest steht dort „Öffnen“ */
export const SEITEN_HOECHSTENS = 50;
/** Breiten der Seitenbilder in Pixeln. Der Browser wählt nach Anzeige und Zoom (`srcset`), andere Breiten gibt es nicht */
export const BILDBREITEN = [600, 1000, 1600, 2400] as const;

/** Die nächste angebotene Breite ab der gewünschten, höchstens die größte */
export const bildbreite = (gewuenscht: number): number => BILDBREITEN.find((breite) => breite >= gewuenscht) ?? BILDBREITEN[BILDBREITEN.length - 1]!;

/**
 * Warum es keine Vorschau gibt: `unlesbar` (beschädigt oder kein PDF), `passwort`, `aufwand` (zu groß, zu lange oder
 * zu viel Speicher) und `stoerung` (der Prozess ließ sich nicht starten oder brach ab; ein neuer Versuch kann gelingen)
 */
export type SeitenGrund = "unlesbar" | "passwort" | "aufwand" | "stoerung" | "ausgelastet";

export interface Seitengroesse {
  /** In Punkt (1/72 Zoll), bei einem Bild in Pixeln: Es zählt nur das Verhältnis */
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

export const ARCHIV_SEITENQUELLEN = ["altbeleg", "auftrag"] as const;
export type ArchivSeitenquelle = (typeof ARCHIV_SEITENQUELLEN)[number];

/** Ohne Archivquelle verwendet die URL wie bisher die Belegablage. */
export function seitenbildUrl(id: string, seite: number, breite: number, archiv?: ArchivSeitenquelle): string {
  const basis = `/api/belegseite/${id}/${seite}?breite=${breite}`;
  return archiv ? `${basis}&archiv=${archiv}` : basis;
}

/** Quellen eines Seitenbilds für `srcset`: jede angebotene Breite mit ihrer Angabe in `w` */
export const bildquellen = (id: string, seite: number, archiv?: ArchivSeitenquelle): string =>
  BILDBREITEN.map((breite) => `${seitenbildUrl(id, seite, breite, archiv)} ${breite}w`).join(", ");

/** Zoom als Faktor: 1 füllt die Breite des Bereichs */
export const ZOOMSTUFEN = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

/** Die nächste Stufe größer (+1) oder kleiner (−1); an den Enden bleibt der Zoom stehen */
export function zoomStufe(zoom: number, richtung: 1 | -1): number {
  const stufe = richtung === 1 ? ZOOMSTUFEN.find((z) => z > zoom + 0.001) : ZOOMSTUFEN.findLast((z) => z < zoom - 0.001);
  return stufe ?? zoom;
}

export const zoomText = (zoom: number): string => `${Math.round(zoom * 100)} %`;

/** Im Uhrzeigersinn; nur Ansicht, die Datei bleibt, wie sie ist */
export type Drehung = 0 | 90 | 180 | 270;

export const weiterGedreht = (drehung: Drehung): Drehung => ((drehung + 90) % 360) as Drehung;

export const liegtQuer = (drehung: Drehung): boolean => drehung === 90 || drehung === 270;

/** Breite durch Höhe der Seite, wie sie gedreht dasteht */
export const seitenverhaeltnis = (groesse: Seitengroesse, drehung: Drehung): number =>
  liegtQuer(drehung) ? groesse.hoehe / groesse.breite : groesse.breite / groesse.hoehe;

/**
 * Breite in Pixeln, in der das Bild einer Seite dasteht, wenn eine aufrechte Seite `aufrecht` breit ist: quer so breit
 * wie die Fläche hoch. Eine Seite ohne Höhe (ein PDF darf das behaupten, etwa mit `/UserUnit 0`) bleibt bei `aufrecht`:
 * Geteilt durch null käme keine Zahl heraus.
 */
export const anzeigebreite = (aufrecht: number, groesse: Seitengroesse, drehung: Drehung): number =>
  Math.max(1, Math.round(aufrecht * (liegtQuer(drehung) && groesse.hoehe > 0 ? groesse.breite / groesse.hoehe : 1)));

/**
 * Die Seite, die als aktuelle gilt: die letzte, deren Oberkante über der Mitte des sichtbaren Bereichs liegt. `oben`
 * sind die Oberkanten der Seiten im Rollbereich, `rollen` und `hoehe` dessen Rollstand und sichtbare Höhe. Zählt ab 1.
 */
export function aktuelleSeite(oben: readonly number[], rollen: number, hoehe: number): number {
  const mitte = rollen + hoehe / 2;
  const letzte = oben.findLastIndex((kante) => kante <= mitte);
  return Math.max(letzte, 0) + 1;
}

/** „Seite 2 von 12“; ein Bild hat keine Seiten */
export const seitenStand = (aktuell: number, seiten: number): string => `Seite ${aktuell} von ${seiten}`;

/** Das Wort, das ein Klick in die Textebene meint: keines, wenn dabei Text markiert wurde. Wer markiert, wollte nicht klicken */
export const geklicktesWort = <W>(wort: W | null, auswahl: { isCollapsed: boolean } | null): W | null => (auswahl?.isCollapsed === false ? null : wort);

/** Lädt Text oder Fundstellen nach, wenn die Vorschau wieder Platz hat. Beim Verlassen endet auch ein wartender Versuch. */
export function ladeVorschaudaten<T extends object>(laden: () => Promise<T | null | "ausgelastet">, fertig: (wert: T | null) => void): () => void {
  let gilt = true;
  let timer: ReturnType<typeof setTimeout>;
  let pause = 500;
  async function versuch() {
    const antwort = await laden().catch(() => null);
    if (!gilt) return;
    if (antwort === "ausgelastet") {
      timer = setTimeout(versuch, pause);
      pause = Math.min(8000, pause * 2);
    } else fertig(antwort);
  }
  void versuch();
  return () => {
    gilt = false;
    clearTimeout(timer);
  };
}
