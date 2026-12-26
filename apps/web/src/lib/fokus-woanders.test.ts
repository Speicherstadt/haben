import { afterEach, describe, expect, it, vi } from "vitest";
import { fokusWoanders, meldungMitFokus } from "./fokus-woanders.ts";

/** Ein Element mit diesem Tag; `matches` kennt nur Listen von Tags, mehr fragt `fokusWoanders` nicht */
const element = (tag: string) => ({ matches: (selektor: string) => selektor.split(", ").includes(tag) }) as unknown as Element;
const bereichMit = (...inhalt: Element[]) => ({ contains: (gesucht: Element) => inhalt.includes(gesucht) }) as unknown as Element;
const fokusAuf = (aktiv: Element | null) => vi.stubGlobal("document", { activeElement: aktiv });

afterEach(() => vi.unstubAllGlobals());

describe("fokusWoanders: Wer woanders arbeitet, behält den Fokus", () => {
  // <main> und der offene Dialog: Safari gibt den Fokus nach einem Klick nicht dem Knopf
  it.each(["body", "main", "dialog"])("auf %s ist der Fokus nur verloren", (tag) => {
    fokusAuf(element(tag));
    expect(fokusWoanders(null)).toBe(false);
    expect(fokusWoanders(bereichMit())).toBe(false);
  });

  it("ohne Element mit Fokus ist er verloren", () => {
    fokusAuf(null);
    expect(fokusWoanders(null)).toBe(false);
  });

  it("im Bereich, der verschwindet, geht er gleich verloren", () => {
    const knopf = element("button");
    fokusAuf(knopf);
    expect(fokusWoanders(bereichMit(knopf))).toBe(false);
  });

  it("in einem Feld außerhalb des Bereichs, oder wenn es keinen Bereich mehr gibt, bleibt er dort", () => {
    fokusAuf(element("input"));
    expect(fokusWoanders(bereichMit(element("button")))).toBe(true);
    expect(fokusWoanders(null)).toBe(true);
  });
});

describe("meldungMitFokus: Die Meldung holt den Fokus nur, wenn er sonst verloren wäre", () => {
  it("nimmt ihn, wenn er mit dem Auslöser verschwindet oder schon weg ist", () => {
    const knopf = element("button");
    fokusAuf(knopf);
    expect(meldungMitFokus("Gelöscht.", bereichMit(knopf))).toEqual({ tone: "ok", text: "Gelöscht.", fokus: true });
    fokusAuf(element("body"));
    expect(meldungMitFokus("Gelöscht.", null)).toEqual({ tone: "ok", text: "Gelöscht.", fokus: true });
  });

  it("lässt ihn, wo man inzwischen weiterarbeitet", () => {
    fokusAuf(element("input"));
    expect(meldungMitFokus("Gelöscht.", bereichMit(element("button")))).toEqual({ tone: "ok", text: "Gelöscht." });
  });
});
