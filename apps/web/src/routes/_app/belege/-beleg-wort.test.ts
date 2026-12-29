import { describe, expect, it, vi } from "vitest";
import { eintragenWort, gewaehltesZiel, wortAlsWert } from "./-beleg-wort.ts";
import type { DocumentFormState } from "./-beleg-zustand.ts";

describe("gewaehltesZiel", () => {
  it("behält ein festes Ziel und einen Satz, den das Formular hat", () => {
    expect(gewaehltesZiel("datum", [])).toBe("datum");
    expect(gewaehltesZiel("satz:1900", [1900])).toBe("satz:1900");
  });

  it("fällt auf die Rechnungsnummer zurück, wenn der Satz verschwindet (§ 13b, gelöschte Position)", () => {
    expect(gewaehltesZiel("satz:1900", [])).toBe("nummer");
    expect(gewaehltesZiel("satz:1900", [700])).toBe("nummer");
  });
});

describe("Angeklicktes Wort der Vorschau (#2289)", () => {
  it("ein Datum wird ein ISO-Datum; ein Wort, das kein Kalendertag ist, passt nicht", () => {
    expect(wortAlsWert("datum", "14.11.2026")).toBe("2026-11-14");
    expect(wortAlsWert("datum", "1.2.2026")).toBe("2026-02-01");
    expect(wortAlsWert("datum", "31.02.2026")).toBeNull();
    expect(wortAlsWert("datum", "Rechnung")).toBeNull();
  });

  it("ein Betrag passt nur, wenn er als Euro lesbar ist", () => {
    expect(wortAlsWert("gesamt", "11,90")).toBe("11,90");
    expect(wortAlsWert("satz:1900", "1,90 €")).toBe("1,90 €");
    expect(wortAlsWert("gesamt", "Netto")).toBeNull();
  });

  it("Nummer und Rechnungssteller nehmen das Wort, ohne Leerzeichen am Rand", () => {
    expect(wortAlsWert("nummer", " 900123 ")).toBe("900123");
    expect(wortAlsWert("lieferant", "Hoster GmbH")).toBe("Hoster GmbH");
    expect(wortAlsWert("nummer", "   ")).toBeNull();
    // Unsichtbares aus dem PDF käme sonst mit, und dieselbe Nummer gälte als eine andere
    expect(wortAlsWert("nummer", "KN-\u200b47\u202e11\u{e0041}")).toBe("KN-4711");
    expect(wortAlsWert("nummer", "\u200b \u2060")).toBeNull();
  });
});

describe("eintragenWort", () => {
  const setInvoiceNumber = vi.fn();
  const setDocumentDate = vi.fn();
  const setGesamt = vi.fn();
  const setSteuerLautBeleg = vi.fn();
  const setDirty = vi.fn();
  const steuerGehalten = { current: new Set<number>([1900]) };

  function formular(extra: Record<string, unknown> = {}) {
    return {
      fieldsDisabled: false,
      reverseCharge: null,
      saetze: [{ taxRate: 1900 }],
      positionen: [],
      zusatzSaetze: [],
      // Wie touch in -beleg-zustand.ts: der Setter bekommt den Wert und das Formular gilt als geändert
      touch: (setter: (value: string) => void) => (value: string) => {
        setter(value);
        setDirty(true);
      },
      setInvoiceNumber,
      setDocumentDate,
      setGesamt,
      setSteuerLautBeleg,
      setDirty,
      steuerGehalten,
      ...extra,
    } as unknown as DocumentFormState;
  }

  it("trägt die Nummer ein", () => {
    expect(eintragenWort(formular(), "nummer", "900123")).toBe(true);
    expect(setInvoiceNumber).toHaveBeenLastCalledWith("900123");
  });

  it("trägt den Betrag als Gesamt laut Beleg ein und macht das Formular geändert", () => {
    setGesamt.mockClear();
    setDirty.mockClear();
    expect(eintragenWort(formular(), "gesamt", "11,90")).toBe(true);
    expect(setGesamt).toHaveBeenLastCalledWith("11,90");
    expect(setDirty).toHaveBeenCalledWith(true);
  });

  it("trägt den Namen als Rechnungssteller über die Kontaktwahl ein", () => {
    const typeSupplierName = vi.fn();
    expect(eintragenWort(formular({ typeSupplierName }), "lieferant", "Hoster GmbH")).toBe(true);
    expect(typeSupplierName).toHaveBeenLastCalledWith("Hoster GmbH");
  });

  it("trägt ein Datum als ISO-Datum ein und lässt ein Wort ohne Datum das Feld in Ruhe", () => {
    setDocumentDate.mockClear();
    expect(eintragenWort(formular(), "datum", "14.11.2026")).toBe(true);
    expect(setDocumentDate).toHaveBeenLastCalledWith("2026-11-14");
    expect(eintragenWort(formular(), "datum", "Rechnung")).toBe(false);
    expect(setDocumentDate).toHaveBeenCalledTimes(1);
  });

  it("gesperrte Felder nehmen kein Wort an", () => {
    setGesamt.mockClear();
    expect(eintragenWort(formular({ fieldsDisabled: true }), "gesamt", "11,90")).toBe(false);
    expect(setGesamt).not.toHaveBeenCalled();
  });

  it("die Steuer eines Satzes gilt statt der gerechneten; ein Satz ohne Zeile im Formular nimmt nichts", () => {
    setSteuerLautBeleg.mockClear();
    setDirty.mockClear();
    steuerGehalten.current.add(1900);
    expect(eintragenWort(formular(), "satz:1900", "1,90")).toBe(true);
    const aenderung = setSteuerLautBeleg.mock.calls[0]?.[0] as (prev: Record<number, string>) => Record<number, string>;
    expect(aenderung({ 700: "0,70" })).toEqual({ 700: "0,70", 1900: "1,90" });
    expect(steuerGehalten.current.has(1900)).toBe(false);
    expect(setDirty).toHaveBeenCalledWith(true);
    expect(eintragenWort(formular(), "satz:700", "0,70")).toBe(false);
  });

  it("ein Satz laut Beleg ohne Position nimmt das Wort als Steuer", () => {
    setSteuerLautBeleg.mockClear();
    // 7 % hat keine Position, nur eine Zeile „laut Beleg“
    expect(eintragenWort(formular({ zusatzSaetze: [700] }), "satz:700", "0,70")).toBe(true);
    const aenderung = setSteuerLautBeleg.mock.calls[0]?.[0] as (prev: Record<number, string>) => Record<number, string>;
    expect(aenderung({})).toEqual({ 700: "0,70" });
  });

  it("bei § 13b gibt es keine Steuer laut Beleg zu übernehmen", () => {
    setSteuerLautBeleg.mockClear();
    expect(eintragenWort(formular({ reverseCharge: "ig_erwerb" }), "satz:1900", "1,90")).toBe(false);
    expect(setSteuerLautBeleg).not.toHaveBeenCalled();
  });
});

describe("Steuerzeichen im angeklickten Wort", () => {
  it("kommen nicht ins Feld", () => {
    expect(wortAlsWert("nummer", "RE\u0001-\u007f2026\u009f")).toBe("RE-2026");
  });
});
