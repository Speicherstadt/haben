import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

let inhalt: ReactElement<{ children: ReactNode[] }>;
vi.mock("./Field.tsx", () => ({
  Field: ({ children }: { children: (c: object) => typeof inhalt }) => {
    inhalt = children({ id: "tags" });
    return null;
  },
}));
const { ContactTagsField } = await import("./ContactTagsField.tsx");

const document = { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} };
vi.stubGlobal("document", document);
vi.stubGlobal("window", { event: undefined, document, addEventListener: () => {}, removeEventListener: () => {} });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const container = {
  nodeType: 1,
  nodeName: "DIV",
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  addEventListener: () => {},
  removeEventListener: () => {},
  ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
} as unknown as HTMLElement;

it("zurückgenommene Änderung: Nach dem Neuladen schickt das Feld den alten Tag nicht mit", async () => {
  const root = createRoot(container);
  let geaendert = false;
  const zeichnen = (name: string) =>
    act(async () =>
      root.render(
        createElement(ContactTagsField, {
          options: [{ id: "1", name, uses: 1 }],
          initial: [name],
          onGeaendert: (wert) => {
            geaendert = wert;
          },
        }),
      ),
    );
  const waehlen = (names: string[]) => act(async () => (inhalt.props.children[0] as ReactElement<{ onChange: (n: string[]) => void }>).props.onChange(names));
  await zeichnen("Alt");
  await waehlen(["Alt", "Vertippt"]);
  expect(renderToStaticMarkup(inhalt)).toContain('name="tags"');
  await waehlen(["Alt"]);
  expect(geaendert).toBe(false);
  expect(renderToStaticMarkup(inhalt)).not.toContain('name="tags"');
  await zeichnen("Neu");
  expect(geaendert).toBe(false);
  expect(renderToStaticMarkup(inhalt)).not.toContain('name="tags"');
});

it("schickt nach dem Neuladen durch eine Karte daneben keine Tags, wenn niemand das Feld angefasst hat", async () => {
  const root = createRoot(container);
  const zeichnen = (name: string) =>
    act(async () => root.render(createElement(ContactTagsField, { options: [{ id: "1", name, uses: 1 }], initial: [name], onGeaendert: () => {} })));
  await zeichnen("Alt");
  expect(renderToStaticMarkup(inhalt)).not.toContain('name="tags"');
  // Anderswo „Alt“ in „Neu“ zusammengeführt, dann Archivieren o. Ä. auf dieser Seite: router.invalidate(), Formular bleibt stehen
  await zeichnen("Neu");
  expect(renderToStaticMarkup(inhalt)).not.toContain('name="tags"');
});
