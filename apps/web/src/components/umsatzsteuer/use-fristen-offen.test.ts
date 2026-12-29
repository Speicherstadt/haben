import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useFristenOffen } from "./use-fristen-offen.ts";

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

type Stand = ReturnType<typeof useFristenOffen>;
function Seite({ noetig, melden }: { noetig: boolean; melden: (stand: Stand) => void }) {
  melden(useFristenOffen(noetig));
  return null;
}

/** Eine Seite, die den Bereich hält; `zeichnen(noetig)` lädt sie mit neuen Daten, wie nach dem Speichern */
function seite() {
  const root = createRoot(container);
  let stand: Stand;
  const melden = (neu: Stand) => {
    stand = neu;
  };
  return {
    zeichnen: (noetig: boolean) => act(async () => root.render(createElement(Seite, { noetig, melden }))),
    umschalten: (offen: boolean) => act(async () => stand[1](offen)),
    offen: () => stand[0],
  };
}

describe("Fristen und Zeitraum ändern: offen oder zu", () => {
  it("bleibt nach dem Speichern offen, wenn der Zeitraum dann passt: Sonst verschwände die Meldung mit", async () => {
    const { zeichnen, offen } = seite();
    await zeichnen(true);
    expect(offen()).toBe(true);
    await zeichnen(false);
    expect(offen()).toBe(true);
  });

  it("klappt auf, wenn erst später etwas zu beheben ist", async () => {
    const { zeichnen, offen } = seite();
    await zeichnen(false);
    expect(offen()).toBe(false);
    await zeichnen(true);
    expect(offen()).toBe(true);
  });

  it("lässt sich zuklappen und bleibt dann zu", async () => {
    const { zeichnen, umschalten, offen } = seite();
    await zeichnen(true);
    await umschalten(false);
    await zeichnen(true);
    expect(offen()).toBe(false);
  });

  it("steht schon in der Seite vom Server offen", () => {
    let offen = false;
    const melden = (stand: Stand) => {
      offen = stand[0];
    };
    renderToStaticMarkup(createElement(Seite, { noetig: true, melden }));
    expect(offen).toBe(true);
  });
});
