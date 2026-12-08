import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Leistung } from "./-beleg-weitere-angaben.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

describe("Beleg Leistungszeitraum", () => {
  it("zeigt bei gesperrtem Beleg kein Datum-leeren-×", () => {
    const f = {
      fieldsDisabled: true,
      serviceFrom: "2026-11-01",
      setServiceFrom: () => {},
      serviceTo: "2026-11-30",
      setServiceTo: () => {},
      error: () => undefined,
      touch: (fn: (v: string) => void) => fn,
    } as unknown as DocumentFormState;

    const html = renderToStaticMarkup(createElement(Leistung, { f }));
    expect(html).not.toContain('aria-label="Datum leeren"');
    expect(html).toContain('value="2026-11-01"');
    expect(html).toContain('value="2026-11-30"');
  });
});
