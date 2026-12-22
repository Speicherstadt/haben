import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { OptionAction } from "../components/OptionList.tsx";
import { sheetFieldKey, type ComboboxOption, defaultRow, listKey, type SearchResult } from "./combobox.ts";

/**
 * Zustand der Trefferliste: offen, getippt, aktive Zeile, Übernahme und Tasten (`listKey`). Im Blatt am Handy (`sheet`)
 * öffnet es sofort, damit das Suchfeld den Fokus noch im Tipp bekommt, und Tab schließt es. Mit `keepOpen` bleibt die
 * Liste nach einer Wahl offen, für eine Wahl mehrerer Einträge (`MultiCombobox`): Ohne Suchtext bleibt die Zeile aktiv, nach
 * einer Suche ist keine aktiv, weil der Aufrufer den Text leert und die Liste dann eine andere ist.
 */
export function useComboboxList<T>({
  sheet,
  value,
  onInput,
  search,
  describe,
  onPick,
  actions,
  freeText,
  commitOnTab,
  afterKey,
  onBlur,
  keepOpen = false,
}: {
  sheet: boolean;
  value: string;
  onInput: (text: string) => void;
  search: () => SearchResult<T>;
  describe: (item: T) => ComboboxOption;
  onPick: (item: T) => void;
  actions: readonly OptionAction[];
  freeText: boolean;
  commitOnTab: boolean;
  afterKey: ((event: KeyboardEvent<HTMLInputElement>) => void) | undefined;
  onBlur: (() => void) | undefined;
  keepOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  /** Pfeile oder Tippen haben den aktiven Treffer bestimmt: Fokusring; ein Druck ins Feld nimmt ihn bis zur nächsten Taste weg */
  const [keyboard, setKeyboard] = useState(false);
  /** Mit den Pfeilen gewählte Zeile; null = die Vorgabe. Die Maus zeigt ihre Zeile nur per :hover, sonst rendert jede Zeile das Feld neu */
  const [moved, setMoved] = useState<number | null>(null);
  /** Seit dem Öffnen der Liste getippt */
  const [typed, setTyped] = useState(false);

  const view = listView({ open, sheet, search, describe, actions, freeText, typed, value, moved });
  const { hits, options, visibleActions, rows, active } = view;

  const previousText = usePreviousText({ sheet, freeText, value, onInput, onBlur });

  function close() {
    previousText.forget();
    setOpen(false);
    setMoved(null);
    setTyped(false);
  }

  /** Ausdrücklich abbrechen (Esc, Tipp daneben, Wischen, „Schließen“); Tab und Enter ohne Treffer schließen nur (`close`) */
  function cancel() {
    previousText.restore();
    close();
  }

  const rememberText = () => {
    if (!open) previousText.remember();
  };

  function commit(row: number) {
    if (keepOpen) {
      setMoved(value.trim() === "" && row < options.length ? row : null);
      setTyped(false);
      if (row >= options.length) visibleActions[row - options.length]?.run();
      else onPick(hits[row]!);
      return;
    }
    close();
    if (row >= options.length) visibleActions[row - options.length]?.run();
    else onPick(hits[row]!);
  }

  /** Im Blatt rendert das Öffnen sofort, damit das Suchfeld den Fokus noch im Tipp bekommt: Nur dann öffnet iOS die Tastatur */
  function openList() {
    rememberText();
    if (!sheet) return setOpen(true);
    flushSync(() => setOpen(true));
  }

  function onType(event: ChangeEvent<HTMLInputElement>) {
    rememberText();
    onInput(event.target.value);
    setMoved(null);
    setTyped(true);
    setKeyboard(true);
    setOpen(true);
  }

  /** Taste im Feld, wenn es am Handy nur das Blatt öffnet */
  function onSheetFieldKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const keyResult = sheetFieldKey(event.key, { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey });
    if (!keyResult) return afterKey?.(event);
    event.preventDefault();
    rememberText();
    // Die Tastatur hat geöffnet: Der aktive Treffer trägt den Ring, sonst übernähme Enter eine Zeile ohne Markierung
    setKeyboard(true);
    if (keyResult.char !== undefined) {
      onInput(freeText ? value + keyResult.char : keyResult.char);
      setTyped(true);
    }
    openList();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    setKeyboard(true);
    // Eine offene, aber leere Liste ohne Vorschläge (freier Text) ist nicht zu sehen: Enter und Esc gehören dann dem Feld bzw. dem Formular
    const step = listKey(event.key, event.altKey, { open: view.popup, active, rows, actionsFrom: options.length, commitOnTab });
    // Im Blatt führt Tab hinaus: Es schließt, und der Fokus geht vom Feld aus weiter
    if (sheet && event.key === "Tab" && step?.action !== "commit") {
      close();
      return;
    }
    if (step?.prevent) event.preventDefault();
    if (step?.stop) event.stopPropagation();
    if (step?.action === "open") {
      rememberText();
      setOpen(true);
    } else if (step?.action === "close") {
      if (event.key === "Escape") cancel();
      else close();
    } else if (step?.action === "commit") commit(step.row);
    else if (step?.action === "move") setMoved(step.row);
    if (!sheet && !event.defaultPrevented) afterKey?.(event);
  }

  const pointer = usePointerInField(setKeyboard, open);
  const handlers = { close, cancel, commit, openList, onType, onKeyDown, onSheetFieldKey };
  return { ...pointer, ...handlers, ...view, keyboard, open, typed };
}

/** Was die offene Liste zeigt und welche Zeile aktiv ist; geschlossen ohne Suche */
function listView<T>({
  open,
  sheet,
  search,
  describe,
  actions,
  freeText,
  typed,
  value,
  moved,
}: {
  open: boolean;
  sheet: boolean;
  search: () => SearchResult<T>;
  describe: (item: T) => ComboboxOption;
  actions: readonly OptionAction[];
  freeText: boolean;
  typed: boolean;
  value: string;
  moved: number | null;
}) {
  const result: SearchResult<T> = open ? search() : { hits: [], total: 0 };
  const options = result.hits.map(describe);
  const visibleActions = open ? actions : [];
  const rows = options.length + visibleActions.length;
  const selectedRow = options.findIndex((option) => option.selected);
  const firstRow = defaultRow({ freeText, typed, text: value, selectedRow, rows: options.length });
  return {
    groups: result.groups,
    hits: result.hits,
    total: result.total,
    options,
    visibleActions,
    rows,
    selectedRow,
    active: Math.min(moved ?? firstRow, rows - 1),
    // Bei freier Eingabe ohne Zeilen (noch kein Artikel im Katalog) gibt es nichts zu zeigen, außer im Blatt das Suchfeld
    popup: open && (sheet || rows > 0 || !freeText),
    expanded: open && rows > 0,
  };
}

/**
 * Text des Felds beim Öffnen der Liste, auch am Desktop: Wird das Fenster bei offener Liste schmal, bricht das Blatt auf
 * denselben Text ab. Wiederhergestellt wird nur im Blatt und ohne freien Text: Dort steht das Feld ohne Tastatur da und
 * zeigte sonst die halbe Suche statt des Werts; freier Text ist selbst der Wert. Tab und Enter ohne Treffer stellen nichts
 * her, das Verlassen des Felds wertet den Text aus wie am Desktop, ein geleertes Feld etwa entfernt den Kontakt.
 */
function usePreviousText({
  sheet,
  freeText,
  value,
  onInput,
  onBlur,
}: {
  sheet: boolean;
  freeText: boolean;
  value: string;
  onInput: (text: string) => void;
  onBlur: (() => void) | undefined;
}) {
  const previous = useRef<string | null>(null);
  /** Den vorigen Text hat `restore` eben gesetzt */
  const restored = useRef(false);

  // Erst nach dem Rendern mit dem vorigen Text: Die Komponente darum hält ihn sonst als Suche (Kontakt, Land, Kategorie),
  // und das nächste Öffnen zeigte nur den Treffer zum Text im Feld. onBlur räumt sie auf wie beim Verlassen des Felds
  useEffect(() => {
    if (!restored.current) return;
    restored.current = false;
    onBlur?.();
  });

  return {
    remember() {
      previous.current ??= value;
    },
    forget() {
      previous.current = null;
    },
    restore() {
      if (!sheet || freeText || previous.current === null) return;
      if (previous.current !== value) onInput(previous.current);
      // Auch bei gleichem Text: Wer geleert und denselben Namen neu getippt hat, hat noch eine Suche, die onBlur aufräumt
      restored.current = true;
    },
  };
}

/**
 * Druck ins Feld der Combobox: Bei geschlossener Liste nimmt er dem aktiven Treffer den Fokusring (`setKeyboard(false)`).
 * Er merkt, ob ein Klick aus dem Feld selbst kam; ein Klick auf das Label wird als Klick aufs Feld weitergereicht und soll
 * nur fokussieren
 */
function usePointerInField(setKeyboard: (keyboard: boolean) => void, open: boolean) {
  const inField = useRef(false);
  return {
    pressedInField() {
      inField.current = true;
      // Nur ein Klick, der die Liste öffnet, beginnt ohne Ring; bei offener Liste bleibt die Markierung der Tastatur
      if (!open) setKeyboard(false);
    },
    /** Kam der Klick aus dem Feld? Setzt die Marke zurück */
    clickFromField() {
      const was = inField.current;
      inField.current = false;
      return was;
    },
  };
}
