import { describe, expect, it } from "vitest";
import { alignsEnd, fallbackPosition, GAP, SIDE } from "./option-list-position.ts";

const viewport = { width: 1280, height: 800 };
/** Feld 240 breit, 40 hoch, oben bei `top` */
const field = (top: number, left = 100, width = 240) => ({ top, bottom: top + 40, left, right: left + width });
const base = { viewport, height: 300, maxAllowed: 320, width: 240 };

describe("fallbackPosition: oben oder unten", () => {
  it("geht nach unten auf, wenn die Liste dort ganz passt", () => {
    expect(fallbackPosition({ ...base, field: field(100) })).toEqual({ top: 140 + GAP, bottom: null, left: 100, maxHeight: 320 });
  });

  it("geht nach oben auf, wenn sie unten nicht passt und oben ganz", () => {
    const position = fallbackPosition({ ...base, field: field(600) });
    expect(position).toMatchObject({ top: null, bottom: 800 - 600 + GAP, maxHeight: 320 });
  });

  it("passt sie nirgends ganz, steht sie auf der Seite mit mehr Platz, gekürzt bis 4px vor den Rand", () => {
    const tall = { ...base, height: 900, maxAllowed: 560 };
    // unten 800 − 390 − 8 = 402, oben 350 − 8 = 342
    expect(fallbackPosition({ ...tall, field: field(350) })).toMatchObject({ top: 390 + GAP, bottom: null, maxHeight: 402 });
    // unten 800 − 490 − 8 = 302, oben 450 − 8 = 442
    expect(fallbackPosition({ ...tall, field: field(450) })).toMatchObject({ top: null, bottom: 800 - 450 + GAP, maxHeight: 442 });
  });

  it("bleibt unten, wenn sie unten ganz passt, auch wenn oben mehr Platz ist", () => {
    expect(fallbackPosition({ ...base, height: 100, field: field(600) })).toMatchObject({ top: 640 + GAP, bottom: null, maxHeight: 152 });
  });
});

describe("fallbackPosition: Bildschirmtastatur", () => {
  it("rechnet mit dem sichtbaren Teil: Deckt die Tastatur den Platz unter dem Feld, geht die Liste nach oben", () => {
    const keyboard = { top: 0, bottom: 380, left: 0, right: 1280 };
    const position = fallbackPosition({ ...base, height: 220, visible: keyboard, field: field(320) });
    expect(position).toMatchObject({ top: null, bottom: 800 - 320 + GAP, maxHeight: 312 });
  });

  it("zählt oben ab dem sichtbaren Teil, wenn er verschoben ist", () => {
    const position = fallbackPosition({ ...base, height: 900, maxAllowed: 560, visible: { top: 200, bottom: 600, left: 0, right: 1280 }, field: field(450) });
    // unten 600 − 490 − 8 = 102, oben 450 − 200 − 8 = 242
    expect(position).toMatchObject({ top: null, maxHeight: 242 });
  });
});

describe("fallbackPosition: zur Seite", () => {
  it("steht linksbündig am Feld, solange sie rechts passt", () => {
    expect(fallbackPosition({ ...base, field: field(100, 900, 120), width: 240 }).left).toBe(900);
  });

  it("steht rechtsbündig, wenn sie breiter als das Feld ist und rechts nicht passt", () => {
    expect(fallbackPosition({ ...base, field: field(100, 1100, 120), width: 240 }).left).toBe(1220 - 240);
  });

  it("richtet sich beim Zoomen nach dem sichtbaren Ausschnitt, nicht nach dem ganzen Fenster", () => {
    // Ausschnitt x 80 bis 360: linksbündig ab 60 ragte sie links, ab 200 rechts hinaus; rechtsbündig am Feld passt sie
    const zoom = { top: 0, bottom: 800, left: 80, right: 360 };
    const position = fallbackPosition({ ...base, visible: zoom, field: field(100, 200, 140), width: 240 });
    expect(position.left).toBe(340 - 240);
    // Ragte auch rechtsbündig links hinaus: 8px Abstand zum Rand des Ausschnitts
    expect(fallbackPosition({ ...base, visible: zoom, field: field(100, 250, 60), width: 260 }).left).toBe(80 + SIDE);
  });

  it("hält am linken Rand Abstand, wenn auch rechtsbündig kein Platz ist", () => {
    expect(fallbackPosition({ ...base, viewport: { width: 300, height: 800 }, field: field(100, 200, 80), width: 290 }).left).toBe(SIDE);
  });
});

describe("alignsEnd", () => {
  it("nur, wenn die Liste breiter als das Feld ist und links ausgerichtet über den rechten Rand ragte", () => {
    expect(alignsEnd(field(100, 1100, 120), 240, 1280)).toBe(true);
    expect(alignsEnd(field(100, 900, 120), 240, 1280)).toBe(false);
    // So breit wie das Feld: steht immer linksbündig, auch am Rand
    expect(alignsEnd(field(100, 1100, 240), 240, 1280)).toBe(false);
  });
});
