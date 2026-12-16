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

/**
 * Ob die Überblendung beim Schließen den Fokus auf ihren Auslöser zurückholt. Nach Escape ist der Dialog sofort zu, das
 * Ereignis „close“ kommt erst danach als eigener Task (HTML Standard, „close the dialog“); wer in dieser Lücke schon ins
 * Formular geklickt hat, behält den Fokus. Zurück also nur, wenn er noch in der Leiste steht oder nirgends (body).
 */
export function returnsFocusOnClose<T>(active: T | null, body: T, overlayContains: (element: T) => boolean): boolean {
  return active === null || active === body || overlayContains(active);
}
