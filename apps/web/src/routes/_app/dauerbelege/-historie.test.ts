import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistorieAngaben } from "./-historie.tsx";

describe("Dauerbeleg-Historie", () => {
  it("zeigt einen auf den Kurs wartenden Beleg nicht als zu prüfen oder mit einem Eurobetrag", () => {
    const html = renderToStaticMarkup(createElement(HistorieAngaben, { status: "wartend", gross: 0, cancelledOn: null }));
    expect(html).toContain("Wartend");
    expect(html).not.toContain("Zu prüfen");
    expect(html).not.toContain("0,00");
  });

  it.each([
    ["neu", null, "Zu prüfen"],
    ["gebucht", null, "Gebucht"],
    ["gebucht", "2026-01-01", "Storniert"],
  ] as const)("zeigt %s mit Betrag", (status, cancelledOn, text) => {
    const html = renderToStaticMarkup(createElement(HistorieAngaben, { status, gross: 11900, cancelledOn }));
    expect(html).toContain(text);
    expect(html).toContain("119,00");
  });
});
