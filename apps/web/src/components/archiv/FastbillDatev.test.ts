import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { anfangsAbgewaehlt, useJahreFuersSkript } from "./FastbillDatev.tsx";

describe("anfangsAbgewaehlt", () => {
  it("hakt das laufende Jahr anfangs nicht an, alle früheren schon (#2027)", () => {
    expect([...anfangsAbgewaehlt([2023, 2024, 2026], new Date(2026, 10, 30))]).toEqual([2026]);
    expect([...anfangsAbgewaehlt([2023, 2024], new Date(2026, 10, 30))]).toEqual([]);
  });
});

let jahre: ReturnType<typeof useJahreFuersSkript>;
function Probe({ years }: { years: number[] }) {
  jahre = useJahreFuersSkript(years);
  return null;
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const document = { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { event: undefined, document, addEventListener: () => {}, removeEventListener: () => {} });
});

const container = {
  nodeType: 1,
  nodeName: "DIV",
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  addEventListener: () => {},
  removeEventListener: () => {},
  ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
} as unknown as HTMLElement;

describe("Jahre fürs Skript (#2027)", () => {
  const laufend = new Date().getFullYear();

  it("hakt das laufende Jahr auch dann nicht an, wenn die Jahre erst nach dem Abruf in Schritt 2 kommen", async () => {
    const root = createRoot(container);
    // Erster Besuch: noch nichts aus FastBill, der Abschnitt hängt aber schon (FastBill gewählt)
    await act(async () => root.render(createElement(Probe, { years: [] })));
    // Der Abruf endet, die Seite lädt die Daten nach; der Abschnitt entsteht dabei nicht neu
    await act(async () => root.render(createElement(Probe, { years: [laufend - 1, laufend] })));
    expect(jahre.selected).toEqual([laufend - 1]);
    await act(async () => root.unmount());
  });

  it("behält, was die Person umgehakt hat, und hakt ein neu dazukommendes Jahr nach der Vorgabe", async () => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { years: [laufend - 2, laufend] })));
    await act(async () => {
      jahre.toggle(laufend - 2, false);
      jahre.toggle(laufend, true);
    });
    expect(jahre.selected).toEqual([laufend]);
    await act(async () => root.render(createElement(Probe, { years: [laufend - 3, laufend - 2, laufend] })));
    expect(jahre.selected).toEqual([laufend - 3, laufend]);
    expect(jahre.isChecked(laufend - 2)).toBe(false);
    await act(async () => root.unmount());
  });
});
