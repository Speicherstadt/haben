import { describe, expect, it } from "vitest";
import {
  clampShare,
  FILE_PREVIEW,
  INVOICE_PREVIEW,
  PIN_DEFAULT_WIDTH,
  PIN_MIN_WIDTH,
  PREVIEW_MODE_KEY,
  parsePreviewMode,
  previewColumns,
  previewLayout,
  readPreviewMode,
  readPreviewShare,
  returnsFocusOnClose,
  shareBounds,
  shareForKey,
  writePreviewMode,
  writePreviewShare,
} from "./vorschau.ts";

describe("previewLayout", () => {
  it("bietet Anheften erst an, wenn Formular und Vorschau ihre Mindestbreite haben", () => {
    expect(previewLayout("angeheftet", PIN_MIN_WIDTH - 1)).toEqual({ canPin: false, pinned: false });
    expect(previewLayout("angeheftet", PIN_MIN_WIDTH)).toEqual({ canPin: true, pinned: true });
  });

  it("zeigt am Handy nur die Überblendung, auch wenn das Gerät sonst angeheftet ist", () => {
    expect(previewLayout("angeheftet", 343)).toEqual({ canPin: false, pinned: false });
  });

  it("heftet ohne gespeicherte Wahl nur auf dem großen Bildschirm an", () => {
    // 14-Zoll-Laptop (1470 px Fenster, #355): Editor rund 1160 px breit
    expect(previewLayout(null, 1158)).toEqual({ canPin: true, pinned: false });
    expect(previewLayout(null, PIN_DEFAULT_WIDTH - 1)).toEqual({ canPin: true, pinned: false });
    expect(previewLayout(null, PIN_DEFAULT_WIDTH)).toEqual({ canPin: true, pinned: true });
  });

  it("folgt der gespeicherten Wahl, wo Anheften geht", () => {
    expect(previewLayout("angeheftet", 1158).pinned).toBe(true);
    expect(previewLayout("ueberblendung", 1900).pinned).toBe(false);
  });

  it("zeigt vor der ersten Messung die Überblendung", () => {
    expect(previewLayout("angeheftet", null)).toEqual({ canPin: false, pinned: false });
  });
});

describe("previewLayout für den Beleg", () => {
  it("heftet im 1024 px breiten Fenster mit eingeklappter Leiste an, mit ausgeklappter nicht", () => {
    // Arbeitsfläche: 1024 − 64 bzw. 232 px Leiste − 2 × 40 px Rand
    expect(previewLayout(null, 880, FILE_PREVIEW)).toEqual({ canPin: true, pinned: true });
    expect(previewLayout(null, 712, FILE_PREVIEW)).toEqual({ canPin: false, pinned: false });
  });

  it("folgt der eigenen Wahl, ausgeblendet bleibt ausgeblendet", () => {
    expect(previewLayout("ueberblendung", 1128, FILE_PREVIEW).pinned).toBe(false);
  });

  it("merkt sich die Wahl getrennt von Rechnung und Angebot", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) };
    writePreviewMode(storage, "ueberblendung", FILE_PREVIEW.key);
    expect(readPreviewMode(storage)).toBeNull();
    expect(readPreviewMode(storage, FILE_PREVIEW.key)).toBe("ueberblendung");
  });
});

describe("gespeicherte Wahl", () => {
  it("nimmt nur die bekannten Werte", () => {
    expect(parsePreviewMode("angeheftet")).toBe("angeheftet");
    expect(parsePreviewMode("ueberblendung")).toBe("ueberblendung");
    expect(parsePreviewMode("seitlich")).toBeNull();
    expect(parsePreviewMode(null)).toBeNull();
  });

  it("schreibt und liest unter einem Schlüssel", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) };
    writePreviewMode(storage, "angeheftet");
    expect(values.get(PREVIEW_MODE_KEY)).toBe("angeheftet");
    expect(readPreviewMode(storage)).toBe("angeheftet");
  });

  it("übersteht einen gesperrten Speicher (privates Fenster)", () => {
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(readPreviewMode(blocked)).toBeNull();
    expect(() => writePreviewMode(blocked, "angeheftet")).not.toThrow();
    expect(readPreviewMode(undefined)).toBeNull();
  });
});

// Nach Escape ist der Dialog sofort zu, das Ereignis „close“ kommt erst danach als eigener Task (HTML, „close the dialog“).
// Wer in dieser Lücke ins Formular klickt, behält den Fokus; zurück auf den Auslöser nur aus der Leiste oder von nirgends.
describe("returnsFocusOnClose", () => {
  const body = { name: "body" };
  const inOverlay = { name: "Schließen" };
  const formField = { name: "Bezeichnung Position 1" };
  const overlayContains = (el: unknown) => el === inOverlay;

  it("holt den Fokus aus der Leiste oder von nirgends zurück auf den Auslöser", () => {
    expect(returnsFocusOnClose(inOverlay, body, overlayContains)).toBe(true);
    expect(returnsFocusOnClose(body, body, overlayContains)).toBe(true);
    expect(returnsFocusOnClose(null, body, overlayContains)).toBe(true);
  });

  it("lässt einen Fokus stehen, den man während der Fahrt hinaus schon gesetzt hat", () => {
    expect(returnsFocusOnClose(formField, body, overlayContains)).toBe(false);
  });
});

describe("Breite der angehefteten Vorschau (#3618)", () => {
  // 1016 px Arbeitsfläche: ohne den Abstand von 16 px teilen sich Vorschau und Formular 1000 px
  it("begrenzt den Anteil durch die Mindestbreiten von Vorschau und Formular", () => {
    expect(shareBounds(1016, FILE_PREVIEW)).toEqual({ min: 0.3, max: 0.46 });
    expect(clampShare(0.4, 1016, FILE_PREVIEW)).toBe(0.4);
    expect(clampShare(0.1, 1016, FILE_PREVIEW)).toBe(0.3);
    expect(clampShare(0.9, 1016, FILE_PREVIEW)).toBe(0.46);
  });

  it("hat an der Grenze zum Anheften keinen Spielraum", () => {
    const { min, max } = shareBounds(PIN_MIN_WIDTH, INVOICE_PREVIEW);
    expect(max).toBeCloseTo(min, 10);
    expect(clampShare(0.9, PIN_MIN_WIDTH, INVOICE_PREVIEW)).toBeCloseTo(min, 10);
  });

  it("begrenzt die Spalten im CSS noch einmal, damit sie in einem schmaleren Fenster halten", () => {
    // Der Beleg steht links, die Rechnung rechts
    expect(previewColumns(0.4, FILE_PREVIEW, "links")).toBe("clamp(300px, calc((100% - 16px) * 0.4), calc(100% - 556px)) minmax(0, 1fr)");
    expect(previewColumns(0.5, INVOICE_PREVIEW, "rechts")).toBe("minmax(0, 1fr) clamp(420px, calc((100% - 16px) * 0.5), calc(100% - 656px))");
  });

  it("ohne eigene Breite bleiben die Spalten aus dem Stylesheet", () => {
    expect(previewColumns(null, FILE_PREVIEW, "links")).toBeUndefined();
  });

  it("verschiebt die Grenze mit den Pfeiltasten in Pfeilrichtung", () => {
    // Links größer heißt nach rechts, rechts größer heißt nach links
    expect(shareForKey("ArrowRight", 0.4, 1016, FILE_PREVIEW, "links")).toBeCloseTo(0.42, 10);
    expect(shareForKey("ArrowLeft", 0.4, 1016, FILE_PREVIEW, "links")).toBeCloseTo(0.38, 10);
    expect(shareForKey("ArrowLeft", 0.4, 1616, INVOICE_PREVIEW, "rechts")).toBeCloseTo(0.42, 10);
    expect(shareForKey("ArrowRight", 0.4, 1616, INVOICE_PREVIEW, "rechts")).toBeCloseTo(0.38, 10);
  });

  it("geht mit Pos1 und Ende an die Grenzen und mit Enter zurück auf die Breite ab Werk", () => {
    expect(shareForKey("Home", 0.4, 1016, FILE_PREVIEW, "links")).toBe(0.3);
    expect(shareForKey("End", 0.4, 1016, FILE_PREVIEW, "links")).toBe(0.46);
    expect(shareForKey("ArrowRight", 0.455, 1016, FILE_PREVIEW, "links")).toBe(0.46);
    expect(shareForKey("Enter", 0.4, 1016, FILE_PREVIEW, "links")).toBeNull();
    expect(shareForKey("Tab", 0.4, 1016, FILE_PREVIEW, "links")).toBeUndefined();
  });

  it("merkt sich den Anteil getrennt für Beleg und Rechnung und vergisst ihn beim Zurücksetzen", () => {
    const daten = new Map<string, string>();
    const speicher = {
      getItem: (k: string) => daten.get(k) ?? null,
      setItem: (k: string, v: string) => void daten.set(k, v),
      removeItem: (k: string) => void daten.delete(k),
    };
    writePreviewShare(speicher, 0.4321987, FILE_PREVIEW);
    expect(Object.fromEntries(daten)).toEqual({ "haben-belegvorschau-breite": "0.4322" });
    expect(readPreviewShare(speicher, FILE_PREVIEW)).toBe(0.4322);
    expect(readPreviewShare(speicher, INVOICE_PREVIEW)).toBeNull();
    writePreviewShare(speicher, null, FILE_PREVIEW);
    expect(daten.size).toBe(0);
  });

  it("verwirft Unsinn im Speicher und einen gesperrten Speicher", () => {
    for (const wert of ["", "abc", "0", "1", "-0.4", "40", "NaN"]) expect(readPreviewShare({ getItem: () => wert }, FILE_PREVIEW)).toBeNull();
    const gesperrt = () => {
      throw new Error("gesperrt");
    };
    expect(readPreviewShare({ getItem: gesperrt }, FILE_PREVIEW)).toBeNull();
    expect(() => writePreviewShare({ setItem: gesperrt, removeItem: gesperrt }, 0.4, FILE_PREVIEW)).not.toThrow();
  });
});
