import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KleinunternehmerHinweis } from "./-zeitraum-hinweise.tsx";

describe("Voranmeldung eines Kleinunternehmers: ob sie nötig ist (§ 18 Abs. 4a UStG)", () => {
  const hinweis = (pflichtig: boolean, schuldetSelbst: boolean, gesendet = false) =>
    renderToStaticMarkup(createElement(KleinunternehmerHinweis, { pflichtig, schuldetSelbst, gesendet }));

  it("mit selbst geschuldeter Steuer im Zeitraum: gib sie ab", () => {
    expect(hinweis(true, true)).toContain("gibst du für diesen Zeitraum eine Voranmeldung ab, weil du darin selbst Umsatzsteuer schuldest");
    expect(hinweis(true, true)).not.toContain("in der Regel keine Voranmeldung");
  });

  it("ohne solche Steuer: keine gebucht, in der Regel keine Voranmeldung", () => {
    expect(hinweis(false, false)).toContain("Für diesen Zeitraum ist keine Steuer gebucht, die du selbst schuldest");
    expect(hinweis(false, false)).toContain("in der Regel keine Voranmeldung ab");
  });

  it("Monat bei vierteljährlicher Abgabe mit solcher Steuer: Neben der Zahllast steht nicht, es sei keine nötig", () => {
    expect(hinweis(false, true)).toBe("");
  });

  it("Gutschrift hebt die Steuer nach dem Senden auf: Neben der Warnung zu den geänderten Buchungen steht nicht, es sei keine nötig", () => {
    expect(hinweis(false, false, true)).toBe("");
  });
});
