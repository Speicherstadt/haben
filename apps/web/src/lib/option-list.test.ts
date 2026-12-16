import { describe, expect, it } from "vitest";
import { selectKey, type ListState, listStep, jumpStart, jumpTarget, TYPEAHEAD_PAUSE_MS, isTyping, continueTyping, type Row } from "./option-list.ts";

const row = (key: string, disabled = false): Row => ({ key, label: key, disabled });
const ROWS = [row("regulaer"), row("steuerfrei"), row("kleinunternehmer", true), row("drittland")];
const closedState: ListState = { open: false, active: -1 };
const openAt = (active: number): ListState => ({ open: true, active });
const context = { rows: ROWS, selected: 0, keepOpen: false };
const noMod = { alt: false, ctrl: false, meta: false };
const alt = { ...noMod, alt: true };

describe("listStep: Probe", () => {
  it("öffnet beim gewählten Eintrag ohne Probe, woanders mit", () => {
    expect(listStep(closedState, { type: "open", row: 0 }, context)).toEqual({ state: openAt(0) });
    expect(listStep(closedState, { type: "open", row: 3 }, context)).toEqual({ state: openAt(3), preview: "drittland" });
  });

  it("zeigt beim Bewegen den Eintrag zur Probe, beim gewählten und gesperrten wieder den Wert", () => {
    expect(listStep(openAt(0), { type: "move", row: 1 }, context).preview).toBe("steuerfrei");
    expect(listStep(openAt(1), { type: "move", row: 0 }, context).preview).toBeNull();
    const onDisabled = listStep(openAt(1), { type: "move", row: 2 }, context);
    expect(onDisabled).toEqual({ state: openAt(2), preview: null });
  });

  it("bewegt bei geschlossener Liste nichts", () => {
    expect(listStep(closedState, { type: "move", row: 1 }, context)).toEqual({ state: closedState });
  });

  it("Esc beendet die Probe ohne Übernahme und schließt", () => {
    const preview = listStep(openAt(0), { type: "move", row: 3 }, context);
    expect(listStep(preview.state, { type: "cancel" }, context)).toEqual({ state: closedState, preview: null });
  });

  it("übernimmt, beendet die Probe und schließt", () => {
    expect(listStep(openAt(3), { type: "select", row: 3 }, context)).toEqual({ state: closedState, preview: null, selected: "drittland" });
  });

  it("bleibt mit keepOpen nach der Wahl offen, Tab schließt trotzdem", () => {
    const open = { ...context, keepOpen: true };
    expect(listStep(openAt(1), { type: "select", row: 1 }, open)).toEqual({ state: openAt(1), preview: null, selected: "steuerfrei" });
    expect(listStep(openAt(1), { type: "select", row: 1, close: true }, open).state).toEqual(closedState);
  });
});

describe("listStep: Aktionen der Fußzeile", () => {
  const withAction = { ...context, rows: [...ROWS, { key: "create", label: "Neu anlegen", disabled: false, action: true as const }] };

  it("zeigt auf einer Aktion keine Probe", () => {
    expect(listStep(openAt(3), { type: "move", row: 4 }, withAction)).toEqual({ state: openAt(4), preview: null });
  });

  it("löst mit Enter oder Klick aus und schließt, ohne etwas zu wählen", () => {
    expect(listStep(openAt(4), { type: "select", row: 4 }, withAction)).toEqual({ state: closedState, preview: null, triggered: "create" });
    expect(listStep(openAt(4), { type: "select", row: 4 }, { ...withAction, keepOpen: true }).state).toEqual(closedState);
  });

  it("löst mit Tab und Alt+Pfeil hoch nie aus, beide schließen nur; die Leertaste löst aus wie Enter", () => {
    expect(listStep(openAt(4), { type: "select", row: 4, close: true }, withAction)).toEqual({ state: closedState, preview: null });
    const keyState = { open: true, active: 4, count: 4, actions: 1, selected: 0, typing: false };
    expect(selectKey("Tab", noMod, keyState)).toEqual({ action: "select", close: true, prevent: false });
    expect(selectKey("ArrowUp", alt, keyState)).toEqual({ action: "select", close: true, prevent: true });
    expect(selectKey(" ", noMod, keyState)).toEqual({ action: "select", close: false, prevent: true });
  });
});

describe("listStep: gesperrte Einträge", () => {
  it("lässt sich ansteuern, aber nicht wählen", () => {
    expect(listStep(openAt(2), { type: "select", row: 2 }, context)).toEqual({ state: openAt(2) });
  });

  it("Tab auf einem gesperrten Eintrag schließt ohne Übernahme", () => {
    expect(listStep(openAt(2), { type: "select", row: 2, close: true }, context)).toEqual({ state: closedState, preview: null });
  });

  it("Enter ohne aktiven Eintrag schließt", () => {
    expect(listStep(openAt(-1), { type: "select", row: -1 }, context)).toEqual({ state: closedState, preview: null });
  });
});

describe("selectKey", () => {
  const closed = { open: false, active: -1, count: 4, selected: 1, typing: false };
  const open = { ...closed, open: true, active: 1 };

  it("öffnet mit Pfeilen, Enter und Leertaste beim gewählten Eintrag", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " "]) expect(selectKey(key, noMod, closed)).toEqual({ action: "open", row: 1, prevent: true });
    expect(selectKey("ArrowDown", alt, closed)).toEqual({ action: "open", row: 1, prevent: true });
    expect(selectKey("ArrowDown", noMod, { ...closed, selected: -1 })).toEqual({ action: "open", row: 0, prevent: true });
  });

  it("öffnet mit Pos1 und Ende beim ersten und letzten Eintrag", () => {
    expect(selectKey("Home", noMod, closed)).toEqual({ action: "open", row: 0, prevent: true });
    expect(selectKey("End", noMod, closed)).toEqual({ action: "open", row: 3, prevent: true });
  });

  it("lässt geschlossen Esc, Tab und Kürzel durch", () => {
    expect(selectKey("Escape", noMod, closed)).toBeNull();
    expect(selectKey("Tab", noMod, closed)).toBeNull();
    expect(selectKey("s", { ...noMod, meta: true }, closed)).toBeNull();
    expect(selectKey("ArrowUp", alt, closed)).toBeNull();
  });

  it("bewegt offen mit Umlauf wie die Combobox, Bild auf und ab ohne", () => {
    expect(selectKey("ArrowDown", noMod, { ...open, active: 3 })).toMatchObject({ action: "move", row: 0 });
    expect(selectKey("ArrowUp", noMod, { ...open, active: 0 })).toMatchObject({ action: "move", row: 3 });
    expect(selectKey("ArrowDown", noMod, open)).toMatchObject({ action: "move", row: 2 });
    expect(selectKey("PageDown", noMod, open)).toMatchObject({ action: "move", row: 3 });
    expect(selectKey("PageUp", noMod, open)).toMatchObject({ action: "move", row: 0 });
    expect(selectKey("End", noMod, open)).toMatchObject({ action: "move", row: 3 });
  });

  it("geht mit den Pfeilen über die Optionen hinaus in die Aktionen und zurück; Pos1 und Ende bleiben bei den Optionen", () => {
    const withActions = { ...open, actions: 2 };
    expect(selectKey("ArrowDown", noMod, { ...withActions, active: 3 })).toMatchObject({ row: 4 });
    expect(selectKey("ArrowDown", noMod, { ...withActions, active: 5 })).toMatchObject({ row: 0 });
    expect(selectKey("ArrowUp", noMod, { ...withActions, active: 4 })).toMatchObject({ row: 3 });
    expect(selectKey("ArrowUp", noMod, { ...withActions, active: 0 })).toMatchObject({ row: 5 });
    expect(selectKey("End", noMod, { ...withActions, active: 0 })).toMatchObject({ row: 3 });
    expect(selectKey("End", noMod, { ...closed, actions: 2 })).toMatchObject({ action: "open", row: 3 });
    // Bild ab bleibt wie Ende bei den Optionen und führt nie auf eine andere Aktion, die Enter dann auslöste
    expect(selectKey("PageDown", noMod, { ...withActions, active: 1 })).toMatchObject({ row: 3 });
    expect(selectKey("PageDown", noMod, { ...withActions, active: 4 })).toMatchObject({ row: 4 });
    // Ohne Optionen öffnet die Liste ohne aktive Zeile: Öffnen führt nie direkt auf eine Aktion (DESIGN.md)
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " ", "Home", "End"]) {
      expect(selectKey(key, noMod, { open: false, active: -1, count: 0, actions: 2, selected: -1, typing: false })).toMatchObject({ action: "open", row: -1 });
    }
    // Nur Aktionen, keine Optionen: Pfeile gehen durch die Aktionen
    expect(selectKey("ArrowDown", noMod, { ...withActions, count: 0, active: -1 })).toMatchObject({ row: 0 });
    expect(selectKey("ArrowDown", noMod, { ...withActions, count: 0, active: 1 })).toMatchObject({ row: 0 });
  });

  it("übernimmt mit Enter, Leertaste und Alt+Pfeil hoch; Tab übernimmt und lässt den Fokus weitergehen", () => {
    expect(selectKey("Enter", noMod, open)).toEqual({ action: "select", close: false, prevent: true });
    expect(selectKey(" ", noMod, open)).toEqual({ action: "select", close: false, prevent: true });
    expect(selectKey("ArrowUp", alt, open)).toEqual({ action: "select", close: true, prevent: true });
    expect(selectKey("Tab", noMod, open)).toEqual({ action: "select", close: true, prevent: false });
  });

  it("Esc bricht ab und hält einen umgebenden Dialog offen", () => {
    expect(selectKey("Escape", noMod, open)).toEqual({ action: "cancel", prevent: true, stop: true });
  });

  it("nimmt Buchstaben als Eingabe, die Leertaste nur während einer", () => {
    expect(selectKey("k", noMod, closed)).toEqual({ action: "type", char: "k", prevent: true });
    expect(selectKey("ä", noMod, open)).toEqual({ action: "type", char: "ä", prevent: true });
    expect(selectKey(" ", noMod, { ...open, typing: true })).toEqual({ action: "type", char: " ", prevent: true });
  });
});

describe("Sprung per Buchstabe", () => {
  const LABELS = ["Regulär", "Reverse Charge", "Steuerfrei", "Ausfuhr", "Übrige"];

  it("springt zum ersten passenden Eintrag nach dem aktiven", () => {
    expect(jumpTarget(LABELS, -1, "r")).toBe(0);
    expect(jumpTarget(LABELS, 0, "r")).toBe(1);
    expect(jumpTarget(LABELS, 1, "r")).toBe(0);
    expect(jumpTarget(LABELS, 0, "s")).toBe(2);
  });

  it("bleibt bei mehr Zeichen auf dem aktiven, wenn er passt", () => {
    expect(jumpTarget(LABELS, 0, "re")).toBe(0);
    expect(jumpTarget(LABELS, 0, "rev")).toBe(1);
  });

  it("geht bei wiederholtem Buchstaben durch alle passenden", () => {
    expect(jumpTarget(LABELS, 1, "rr")).toBe(0);
    expect(jumpTarget(LABELS, 0, "rrr")).toBe(1);
  });

  it("vergleicht ohne Akzente und Groß- und Kleinschreibung", () => {
    expect(jumpTarget(LABELS, 0, "u")).toBe(4);
    expect(jumpTarget(LABELS, 0, "Ü")).toBe(4);
    expect(jumpTarget(LABELS, 0, "x")).toBe(-1);
    expect(jumpTarget([], 0, "a")).toBe(-1);
  });

  it("sucht von einer Aktion der Fußzeile aus ab der ersten Option", () => {
    const labels = ["Apfel", "Banane", "Avocado", "Birne"];
    expect(jumpTarget(labels, jumpStart({ open: true, active: 4, selected: 1, count: 4 }), "a")).toBe(0);
    expect(jumpTarget(labels, jumpStart({ open: true, active: 0, selected: 1, count: 4 }), "a")).toBe(2);
    expect(jumpTarget(labels, jumpStart({ open: false, active: -1, selected: 1, count: 4 }), "a")).toBe(2);
  });

  it("beginnt nach einer Pause eine neue Eingabe", () => {
    const first = continueTyping({ text: "", time: 0 }, "r", 1000);
    const second = continueTyping(first, "e", 1000 + TYPEAHEAD_PAUSE_MS);
    expect(second.text).toBe("re");
    expect(continueTyping(second, "s", 1001 + 2 * TYPEAHEAD_PAUSE_MS).text).toBe("s");
    expect(isTyping(second, 1000 + 2 * TYPEAHEAD_PAUSE_MS)).toBe(true);
    expect(isTyping(second, 1001 + 2 * TYPEAHEAD_PAUSE_MS)).toBe(false);
  });
});
