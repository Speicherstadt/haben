import { afterEach, describe, expect, it, vi } from "vitest";
import { scrollleisteMerken } from "./seitensperre.ts";

/** Seite mit klassischer Scrollleiste von 15 px; `gesperrt`: Eine Sperre (overflow: hidden) hat sie schon weggenommen */
function seite(gesperrt: boolean) {
  const gesetzt = new Map<string, string>();
  const html = { clientWidth: gesperrt ? 600 : 585, style: { setProperty: (name: string, wert: string) => gesetzt.set(name, wert) } };
  vi.stubGlobal("window", { innerWidth: 600 });
  vi.stubGlobal("document", { documentElement: html, querySelector: () => null });
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: gesperrt ? "hidden" : "visible" }));
  return gesetzt;
}

afterEach(() => vi.unstubAllGlobals());

describe("scrollleisteMerken", () => {
  it("misst die Leiste, solange die Seite frei ist", () => {
    const gesetzt = seite(false);
    scrollleisteMerken();
    expect(gesetzt.get("--page-scrollbar")).toBe("15px");
  });

  it("behält die gemerkte Breite, solange eine Sperre steht, auch die der Vorschau, die noch hinausfährt", () => {
    const gesetzt = seite(true);
    scrollleisteMerken();
    expect(gesetzt.has("--page-scrollbar")).toBe(false);
  });
});
