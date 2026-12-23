/**
 * Vorschau der Belegeditoren (#357): als Überblendung über dem Formular oder neben ihm angeheftet. Die Wahl liegt je
 * Gerät im Browser (localStorage), nicht auf dem Server; ob Anheften geht, entscheidet die Breite des Editors.
 */
export type PreviewMode = "ueberblendung" | "angeheftet";

export const PREVIEW_MODE_KEY = "haben-vorschau";

/**
 * Mindestbreiten in px: Schmaler schneidet das Formular Felder ab (USt zeigt auf dem 14-Zoll-Laptop nur „1…“, #355),
 * schmaler ist die Vorschau nicht mehr lesbar. Dazu der Abstand zwischen den Spalten (`.preview-layout`).
 */
export const FORM_MIN_WIDTH = 640;
export const PREVIEW_MIN_WIDTH = 420;
export const PREVIEW_GAP = 16;
export const PIN_MIN_WIDTH = FORM_MIN_WIDTH + PREVIEW_MIN_WIDTH + PREVIEW_GAP;

/**
 * Ohne gespeicherte Wahl heftet die Vorschau erst an, wo das Formular daneben noch reichlich Platz hat: auf dem großen
 * Bildschirm (ab etwa 1720 px Fensterbreite). Auf dem Laptop ist das Formular sonst zu eng, dort zuerst die Überblendung.
 */
export const PIN_DEFAULT_WIDTH = 1400;

/**
 * Grenzen und Speicherplatz einer Vorschau: Rechnung, Angebot und Mahnung teilen sich eine Wahl, der Beleg hat seine
 * eigene. Beim Prüfen eines Belegs steht er ab Werk links neben dem Formular (#1975), schmaler als das Blatt einer Rechnung.
 */
export type PreviewConfig = {
  key: string;
  formMinWidth: number;
  previewMinWidth: number;
  gap: number;
  /** Ohne gespeicherte Wahl angeheftet ab dieser Breite des Editors */
  pinDefaultWidth: number;
};

export const INVOICE_PREVIEW: PreviewConfig = {
  key: PREVIEW_MODE_KEY,
  formMinWidth: FORM_MIN_WIDTH,
  previewMinWidth: PREVIEW_MIN_WIDTH,
  gap: PREVIEW_GAP,
  pinDefaultWidth: PIN_DEFAULT_WIDTH,
};

/**
 * Originaldatei, also der Beleg beim Prüfen: 300 px Beleg neben 540 px Formular, so passt beides mit eingeklappter Leiste ins 1024 px breite Fenster
 * (880 px Arbeitsfläche); mit ausgeklappter Leiste bleibt dort nur die Überblendung. Angeheftet ist er, wo es geht.
 */
export const FILE_PREVIEW: PreviewConfig = { key: "haben-belegvorschau", formMinWidth: 540, previewMinWidth: 300, gap: PREVIEW_GAP, pinDefaultWidth: 0 };

export function parsePreviewMode(value: string | null | undefined): PreviewMode | null {
  return value === "ueberblendung" || value === "angeheftet" ? value : null;
}

/**
 * Was der Editor bei dieser Breite zeigt: Anheften nur, wenn Formular und Vorschau ihre Mindestbreite haben; sonst
 * (Handy, schmales Fenster) nur die Überblendung, auch wenn das Gerät sonst angeheftet ist. Breite unbekannt (Server,
 * vor der ersten Messung): Überblendung, damit das Formular nicht erst schmal und dann breit gezeichnet wird.
 */
export function previewLayout(stored: PreviewMode | null, width: number | null, config: PreviewConfig = INVOICE_PREVIEW): { canPin: boolean; pinned: boolean } {
  if (width === null || width < config.formMinWidth + config.previewMinWidth + config.gap) return { canPin: false, pinned: false };
  const mode = stored ?? (width >= config.pinDefaultWidth ? "angeheftet" : "ueberblendung");
  return { canPin: true, pinned: mode === "angeheftet" };
}

/** Chrome mit gesperrten Websitedaten wirft schon beim Zugriff auf window.localStorage; dann gilt die Wahl bis zum Neuladen */
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Lesen und Schreiben scheitern still, etwa im privaten Fenster: Dann gilt die Vorgabe nach Breite */
export function readPreviewMode(storage: Pick<Storage, "getItem"> | undefined, key = PREVIEW_MODE_KEY): PreviewMode | null {
  try {
    return parsePreviewMode(storage?.getItem(key));
  } catch {
    return null;
  }
}

export function writePreviewMode(storage: Pick<Storage, "setItem"> | undefined, mode: PreviewMode, key = PREVIEW_MODE_KEY): void {
  try {
    storage?.setItem(key, mode);
  } catch {
    // Nur für dieses Mal: die Wahl gilt bis zum Neuladen
  }
}

/** Auf welcher Seite des Formulars die Vorschau steht: der Beleg links, das Blatt einer Rechnung rechts */
export type PreviewSide = "links" | "rechts";

/** Schritt der Pfeiltasten: am Laptop gut 20 px */
const SHARE_STEP = 0.02;

/** Grenzen für den Anteil der Vorschau an der Breite ohne den Abstand (#3618), aus den Mindestbreiten von Vorschau und Formular */
export function shareBounds(width: number, { formMinWidth, previewMinWidth, gap }: PreviewConfig): { min: number; max: number } {
  const space = width - gap;
  const min = previewMinWidth / space;
  return { min, max: Math.max(min, (space - formMinWidth) / space) };
}

export function clampShare(share: number, width: number, config: PreviewConfig): number {
  const { min, max } = shareBounds(width, config);
  return Math.min(max, Math.max(min, share));
}

/** Spalten mit eigener Breite; `clamp` hält die Mindestbreiten auch, wenn das Fenster danach schmaler wird. Ohne sie gilt `styles.css` */
export function previewColumns(share: number | null, { formMinWidth, previewMinWidth, gap }: PreviewConfig, side: PreviewSide): string | undefined {
  if (share === null) return undefined;
  const pane = `clamp(${previewMinWidth}px, calc((100% - ${gap}px) * ${share}), calc(100% - ${gap + formMinWidth}px))`;
  return side === "links" ? `${pane} minmax(0, 1fr)` : `minmax(0, 1fr) ${pane}`;
}

/**
 * Tasten des Griffs nach dem Muster „Window Splitter“ der WAI-ARIA APG (https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/):
 * Die Pfeile verschieben die Grenze in ihre Richtung, Pos1 und Ende gehen an die Grenzen. Anders als dort
 * klappt Enter nichts zu (dafür gibt es „Ausblenden“), sondern stellt wie der Doppelklick die Breite ab Werk her (null). undefined: keine Taste des Griffs.
 */
export function shareForKey(key: string, share: number, width: number, config: PreviewConfig, side: PreviewSide): number | null | undefined {
  const wider = side === "links" ? "ArrowRight" : "ArrowLeft";
  if (key === "Enter") return null;
  if (key === "Home") return shareBounds(width, config).min;
  if (key === "End") return shareBounds(width, config).max;
  if (key === "ArrowLeft" || key === "ArrowRight") return clampShare(share + (key === wider ? SHARE_STEP : -SHARE_STEP), width, config);
  return undefined;
}

const shareKey = (config: PreviewConfig) => `${config.key}-breite`;

/** Der gemerkte Anteil; ohne ihn, mit Unsinn darin oder ohne Speicher gilt die Breite ab Werk */
export function readPreviewShare(storage: Pick<Storage, "getItem"> | undefined, config: PreviewConfig): number | null {
  try {
    const share = Number(storage?.getItem(shareKey(config)) ?? Number.NaN);
    return share > 0 && share < 1 ? share : null;
  } catch {
    return null;
  }
}

export function writePreviewShare(storage: Pick<Storage, "setItem" | "removeItem"> | undefined, share: number | null, config: PreviewConfig): void {
  try {
    if (share === null) storage?.removeItem(shareKey(config));
    else storage?.setItem(shareKey(config), String(Number(share.toFixed(4))));
  } catch {
    // Nur für dieses Mal: die Breite gilt bis zum Neuladen
  }
}

/**
 * Ob die Überblendung beim Schließen den Fokus auf ihren Auslöser zurückholt. Nach Escape ist der Dialog sofort zu, das
 * Ereignis „close“ kommt erst danach als eigener Task (HTML Standard, „close the dialog“); wer in dieser Lücke schon ins
 * Formular geklickt hat, behält den Fokus. Zurück also nur, wenn er noch in der Leiste steht oder nirgends (body).
 */
export function returnsFocusOnClose<T>(active: T | null, body: T, overlayContains: (element: T) => boolean): boolean {
  return active === null || active === body || overlayContains(active);
}
