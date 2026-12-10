import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Fundstellen } from "../lib/fundstellen.ts";
import { FundMarke, FundstellenAnbieter } from "./Fundstellen.tsx";

interface Knoten {
  nodeType: number;
  tagName?: string;
  data?: string;
  children: Knoten[];
  parentNode: Knoten | null;
  attributes: Record<string, string>;
  className?: string;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild(child: Knoten): Knoten;
  insertBefore(child: Knoten, before: Knoten | null): Knoten;
  removeChild(child: Knoten): Knoten;
  compareDocumentPosition(other: Knoten): number;
  get textContent(): string;
  set textContent(value: string);
}

function knoten(nodeType: number, tagName?: string, data?: string): Knoten {
  const self: Knoten = {
    nodeType,
    tagName,
    data,
    children: [],
    parentNode: null,
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    removeAttribute(name) {
      delete this.attributes[name];
    },
    appendChild(child) {
      return this.insertBefore(child, null);
    },
    insertBefore(child, before) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const index = before ? this.children.indexOf(before) : -1;
      if (index === -1) this.children.push(child);
      else this.children.splice(index, 0, child);
      return child;
    },
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index !== -1) this.children.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    compareDocumentPosition(other) {
      if (this.parentNode && other.parentNode === this.parentNode) {
        return this.parentNode.children.indexOf(this) < this.parentNode.children.indexOf(other) ? 4 : 2;
      }
      return 0;
    },
    get textContent() {
      if (this.nodeType === 3) return this.data ?? "";
      return this.children.map((c) => c.textContent).join("");
    },
    set textContent(value) {
      this.children = value ? [knoten(3, undefined, value)] : [];
    },
  };
  return self;
}

const belegDaten: Fundstellen = {
  gefunden: [{ nr: 1, feld: "invoiceNumber", name: "Rechnungsnummer", wert: "KN-4711", seite: 1, box: { x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.05 } }],
  nichtGefunden: [{ feld: "documentDate", name: "Belegdatum", wert: "30.09.2025" }],
};

describe("FundstellenAnbieter", () => {
  const vorher = globalThis.document;
  afterEach(() => {
    vi.useRealTimers();
    globalThis.document = vorher;
  });

  it("holt Fundstellen nach Auslastung nach und verwirft sie beim Wechsel zu einem Bild", async () => {
    const wurzel = knoten(1, "div");
    globalThis.document = {
      createElement: (tag: string) => knoten(1, tag),
      createElementNS: (_ns: string, tag: string) => knoten(1, tag),
      createTextNode: (text: string) => knoten(3, undefined, text),
      createComment: (text: string) => knoten(8, undefined, text),
    } as unknown as Document;

    vi.useFakeTimers();
    const laden = vi.fn().mockResolvedValueOnce("ausgelastet").mockResolvedValue(belegDaten);
    const tree = (pdf: boolean) =>
      createElement(
        FundstellenAnbieter,
        { belegId: "beleg-1", pdf, stand: "1", laden },
        createElement(FundMarke, { key: "n", feld: "invoiceNumber" }),
        createElement(FundMarke, { key: "d", feld: "documentDate" }),
      );

    const root = createRoot(wurzel as unknown as Element);
    await act(async () => {
      root.render(tree(true));
      await Promise.resolve();
    });
    expect(wurzel.textContent).toBe("");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(laden).toHaveBeenCalledTimes(2);
    expect(wurzel.textContent).toContain("1");
    expect(wurzel.textContent).toContain("!so nicht im Beleg gefunden");

    await act(async () => {
      root.render(tree(false));
    });
    expect(wurzel.textContent).toBe("");
    await act(async () => {
      root.unmount();
    });
  });
});
