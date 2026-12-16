import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SsoErneuerungAusnahme } from "./sso-vorab.ts";
import { useAction } from "./use-action.ts";

let action: ReturnType<typeof useAction>;
function Probe() {
  action = useAction();
  return null;
}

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

it("zeigt zentrale SSO-Fehler nicht doppelt, andere Aktionsfehler aber weiterhin an", async () => {
  const root = createRoot(container);
  await act(async () => root.render(createElement(Probe)));
  let result = true;

  await act(async () => {
    result = await action.run(async () => {
      throw new SsoErneuerungAusnahme("Die Anmeldung wurde abgebrochen.");
    });
  });
  expect(result).toBe(false);
  expect(action.busy).toBe(false);
  expect(action.notice).toBeNull();

  await act(async () => {
    result = await action.run(async () => {
      throw new Error("Allgemeiner Fehler");
    });
  });
  expect(result).toBe(false);
  expect(action.notice).toEqual({ tone: "danger", text: "Allgemeiner Fehler" });

  await act(async () => root.unmount());
});
