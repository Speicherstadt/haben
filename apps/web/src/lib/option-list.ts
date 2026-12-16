import { moveActive, normalize } from "./combobox.ts";

/**
 * Logik der aufgeklappten Liste ohne React (`components/OptionList.tsx`): welcher Eintrag aktiv ist, was eine Taste
 * in der Auswahl bewirkt, wohin getippte Buchstaben springen und wann ein Eintrag zur Probe gezeigt wird.
 */

/** Was die Logik von einem Eintrag wissen muss */
export interface Row {
  key: string;
  label: string;
  disabled: boolean;
  /** Aktion der Fußzeile (etwa „Neuen Kunden anlegen“): steht nach den Optionen, wird ausgelöst statt gewählt */
  action?: true;
}

export interface ListState {
  open: boolean;
  /** Eintrag, auf dem Pfeiltasten oder Maus stehen; -1 heißt: keiner */
  active: number;
}

export type ListEvent =
  | { type: "open"; row: number }
  | { type: "move"; row: number }
  /** `close` schließt auch mit keepOpen, etwa bei Tab */
  | { type: "select"; row: number; close?: boolean }
  /** Esc, Klick daneben oder Fokus weg: nichts übernehmen */
  | { type: "cancel" };

export interface ListStep {
  state: ListState;
  /** Eintrag zur Probe; null heißt: wieder den gewählten Wert zeigen. Fehlt, ändert sich nichts an der Probe */
  preview?: string | null;
  /** Übernommener Eintrag */
  selected?: string;
  /** Ausgelöste Aktion der Fußzeile */
  triggered?: string;
}

/**
 * Ein Schritt der Liste. Pfeiltasten und Maus zeigen den aktiven Eintrag zur Probe, ein gesperrter zeigt keine; Klick
 * oder Enter übernehmen und beenden die Probe, Esc beendet sie ohne Übernahme und stellt so den vorherigen Wert zurück.
 * Ein gesperrter Eintrag lässt sich ansteuern, damit sein Grund vorgelesen wird, aber nicht wählen. Eine Aktion der
 * Fußzeile zeigt keine Probe; Enter oder Klick lösen sie aus und schließen die Liste, Tab löst sie nie aus.
 */
export function listStep(
  state: ListState,
  event: ListEvent,
  { rows, selected, keepOpen }: { rows: readonly Row[]; selected: number; keepOpen: boolean },
): ListStep {
  const previewOf = (row: number) => {
    const item = rows[row];
    return item && !item.disabled && !item.action && row !== selected ? item.key : null;
  };
  switch (event.type) {
    case "open": {
      const active = Math.min(event.row, rows.length - 1);
      // Öffnet die Liste woanders als beim gewählten Eintrag (Pos1, Ende, Buchstabe), gilt das wie eine Bewegung
      return active !== selected ? { state: { open: true, active }, preview: previewOf(active) } : { state: { open: true, active } };
    }
    case "move": {
      if (!state.open) return { state };
      const active = Math.min(event.row, rows.length - 1);
      return { state: { open: true, active }, preview: previewOf(active) };
    }
    case "select": {
      const item = rows[event.row];
      // Ohne aktiven Eintrag schließt die Liste; ein gesperrter bleibt offen stehen, außer Tab geht weiter
      if (!item || (item.disabled && event.close)) return { state: { open: false, active: -1 }, preview: null };
      if (item.disabled) return { state };
      if (item.action)
        return event.close ? { state: { open: false, active: -1 }, preview: null } : { state: { open: false, active: -1 }, preview: null, triggered: item.key };
      const open = keepOpen && !event.close;
      return { state: { open, active: open ? event.row : -1 }, preview: null, selected: item.key };
    }
    case "cancel":
      return { state: { open: false, active: -1 }, preview: null };
  }
}

/** Was eine Taste auf dem Knopf der Auswahl bewirkt; `prevent` verhindert die Standardaktion, `stop` das Weiterreichen */
export type SelectKeyResult = { prevent: boolean; stop?: true } & (
  | { action: "open" | "move"; row: number }
  | { action: "select"; close: boolean }
  | { action: "cancel" }
  | { action: "type"; char: string }
);

/** Druckbares Zeichen ohne Strg, Alt oder Befehlstaste */
const printable = (key: string, mod: { alt: boolean; ctrl: boolean; meta: boolean }) => key.length === 1 && !mod.alt && !mod.ctrl && !mod.meta;

/** Sprung mit Bild auf und ab */
const PAGE_STEP = 10;

/**
 * Tasten nach dem WAI-ARIA-Muster „Select-Only Combobox“ (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/):
 * Pfeile, Enter und Leertaste öffnen beim gewählten Eintrag, Pos1 und Ende beim ersten und letzten, ein Buchstabe beim
 * passenden. Offen bewegen Pfeile mit Umlauf wie in der Combobox, über die Optionen hinaus in die Aktionen der Fußzeile;
 * Pos1 und Ende bleiben bei den Optionen. Enter, Leertaste und Alt+Pfeil hoch übernehmen, Tab übernimmt und geht weiter,
 * Esc schließt ohne Übernahme. Während einer Eingabe zählt die Leertaste als Zeichen. null heißt: Die Liste verbraucht
 * die Taste nicht.
 */
export function selectKey(
  key: string,
  mod: { alt: boolean; ctrl: boolean; meta: boolean },
  {
    open,
    active,
    count,
    actions = 0,
    selected,
    typing,
  }: {
    open: boolean;
    active: number;
    /** Zahl der Optionen */
    count: number;
    /** Zahl der Aktionen der Fußzeile */
    actions?: number;
    selected: number;
    typing: boolean;
  },
): SelectKeyResult | null {
  const last = Math.max(count - 1, 0);
  const total = count + actions;
  if (!open) {
    // Ohne Optionen öffnet die Liste ohne aktive Zeile; Öffnen führt nie direkt auf eine Aktion der Fußzeile
    const start = (row: number) => (count === 0 ? -1 : row);
    if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
      if (key === "ArrowUp" && mod.alt) return null;
      return { action: "open", row: start(Math.max(selected, 0)), prevent: true };
    }
    if (key === "Home") return { action: "open", row: start(0), prevent: true };
    if (key === "End") return { action: "open", row: start(last), prevent: true };
    if (printable(key, mod)) return { action: "type", char: key, prevent: true };
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return { action: "move", row: mod.alt ? active : moveActive(active, total, "ArrowDown"), prevent: true };
    case "ArrowUp":
      return mod.alt ? { action: "select", close: true, prevent: true } : { action: "move", row: moveActive(active, total, "ArrowUp"), prevent: true };
    case "Home":
      return { action: "move", row: 0, prevent: true };
    case "End":
      return { action: "move", row: last, prevent: true };
    case "PageUp":
      return { action: "move", row: Math.max(active - PAGE_STEP, 0), prevent: true };
    case "PageDown":
      // Wie Ende bleibt Bild ab bei den Optionen; auf einer Aktion bleibt es stehen, damit Enter nie eine andere auslöst
      return { action: "move", row: active < count ? Math.min(active + PAGE_STEP, last) : active, prevent: true };
    case "Enter":
      return { action: "select", close: false, prevent: true };
    case "Escape":
      return { action: "cancel", prevent: true, stop: true };
    case "Tab":
      return { action: "select", close: true, prevent: false };
    case " ":
      return typing ? { action: "type", char: " ", prevent: true } : { action: "select", close: false, prevent: true };
  }
  if (printable(key, mod)) return { action: "type", char: key, prevent: true };
  return null;
}

/** Getippte Zeichen für den Sprung zu einem Eintrag; nach einer Pause beginnt eine neue Eingabe */
export interface TypeaheadBuffer {
  text: string;
  time: number;
}

export const TYPEAHEAD_PAUSE_MS = 500;

export function continueTyping(prev: TypeaheadBuffer, char: string, now: number): TypeaheadBuffer {
  const text = now - prev.time > TYPEAHEAD_PAUSE_MS ? char : prev.text + char;
  return { text, time: now };
}

/** Läuft eine Eingabe noch, zählt die Leertaste zu ihr */
export const isTyping = (prev: TypeaheadBuffer, now: number) => prev.text !== "" && now - prev.time <= TYPEAHEAD_PAUSE_MS;

/**
 * Ab wo der Sprung per Buchstabe sucht: offen ab der aktiven Option, geschlossen ab der gewählten. Steht die Tastatur auf
 * einer Aktion der Fußzeile, ab der ersten Option, damit der erste passende Eintrag gewinnt.
 */
export const jumpStart = ({ open, active, selected, count }: { open: boolean; active: number; selected: number; count: number }) =>
  !open ? selected : active < count ? active : -1;

/**
 * Eintrag, dessen Bezeichnung mit dem Getippten beginnt; -1 heißt: keiner. Ein einzelner Buchstabe sucht ab dem Eintrag
 * nach dem aktiven, so springt wiederholtes Drücken derselben Taste („r“, „r“) durch alle passenden. Mehr Zeichen suchen
 * ab dem aktiven, damit „re“ nach „r“ auf demselben Eintrag bleibt, wenn er passt. Verglichen wird wie in der Suche der
 * Combobox: „ä“ findet sich mit „a“.
 */
export function jumpTarget(labels: readonly string[], active: number, text: string): number {
  const count = labels.length;
  if (count === 0 || text === "") return -1;
  const sameChar = [...text].every((char) => char === text[0]);
  const query = normalize(sameChar ? text[0]! : text);
  const start = sameChar ? active + 1 : Math.max(active, 0);
  for (let step = 0; step < count; step++) {
    const row = (((start + step) % count) + count) % count;
    if (normalize(labels[row]!).startsWith(query)) return row;
  }
  return -1;
}
