import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import type { SteuerRuecklageBericht } from "../server/modules/liquiditaet/index.ts";
import { useRuecklageSpeichern } from "./use-ruecklage-speichern.ts";

const router = vi.hoisted(() => ({ invalidate: vi.fn(async (_: object) => {}) }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => router }));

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

let speicher: ReturnType<typeof useRuecklageSpeichern>;
function Probe({ bericht }: { bericht: SteuerRuecklageBericht }) {
  speicher = useRuecklageSpeichern(bericht);
  return null;
}
const bericht = (fehlt: number) => ({ ergebnis: { anteil: 0, einkommensteuer: 0, bedarf: 0, fehlt } }) as SteuerRuecklageBericht;
const meldungen = () => [speicher("satz").notice, speicher("gewinnanteile").notice];

beforeEach(() => router.invalidate.mockClear());

it("zeigt Erfolg und Fehler nur an dem Formular, das zuletzt gespeichert hat, mit dem Ergebnis nach dem Neuladen (#4219)", async () => {
  const root = createRoot(container);
  const zeichnen = (fehlt: number) => root.render(createElement(Probe, { bericht: bericht(fehlt) }));
  await act(async () => zeichnen(90_000));
  expect(meldungen()).toEqual([null, null]);

  router.invalidate.mockImplementation(async () => zeichnen(360_000));
  await act(async () => speicher("gewinnanteile").speichern(async () => {}, "Gewinnanteile für 2026 gespeichert."));
  expect(router.invalidate).toHaveBeenCalledWith({ sync: true });
  expect(meldungen()).toEqual([null, { tone: "ok", text: "Gewinnanteile für 2026 gespeichert. Es fehlen 3.600,00\u00a0€." }]);

  await act(async () => speicher("satz").speichern(async () => {}, "Prozentsatz gespeichert."));
  expect(meldungen()).toEqual([{ tone: "ok", text: "Prozentsatz gespeichert. Es fehlen 3.600,00\u00a0€." }, null]);

  const scheitert = async () => {
    throw new Error("Keine Verbindung");
  };
  await act(async () => speicher("gewinnanteile").speichern(scheitert, "Gewinnanteile für 2026 gespeichert."));
  expect(meldungen()).toEqual([null, { tone: "danger", text: "Keine Verbindung" }]);
  await act(async () => root.unmount());
});
