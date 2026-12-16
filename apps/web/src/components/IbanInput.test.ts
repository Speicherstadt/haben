import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ibanAnzeige, ibanCaret, ibanEingabe, IbanInput } from "./IbanInput.tsx";

describe("ibanEingabe", () => {
  it("gruppiert eine deutsche IBAN in Vierergruppen, alles groß geschrieben", () => {
    expect(ibanEingabe("de89370400440532013000")).toBe("DE89 3704 0044 0532 0130 00");
    expect(ibanEingabe("DE8937040044")).toBe("DE89 3704 0044");
    expect(ibanEingabe("DE89 3704 0044")).toBe("DE89 3704 0044");
    expect(ibanEingabe("")).toBe("");
  });

  it("lässt IBANs anderer Länder, wie sie getippt sind", () => {
    expect(ibanEingabe("gb29nwbk60161331926819")).toBe("GB29NWBK60161331926819");
    expect(ibanEingabe("gb29 nwbk 6016")).toBe("GB29 NWBK 6016");
  });

  it("nimmt bei einer deutschen IBAN nach dem Ländercode nur Ziffern an", () => {
    expect(ibanEingabe("de89x3704")).toBe("DE89 3704");
    expect(ibanEingabe("de89X3704!0044")).toBe("DE89 3704 0044");
  });

  it("nimmt bei einer deutschen IBAN höchstens zwanzig Ziffern an", () => {
    expect(ibanEingabe("de893704004405320130001")).toBe("DE89 3704 0044 0532 0130 00");
    expect(ibanEingabe("de89 3704 0044 0532 0130 001")).toBe("DE89 3704 0044 0532 0130 00");
  });
});

describe("ibanAnzeige", () => {
  it("gruppiert eine gespeicherte deutsche IBAN", () => {
    expect(ibanAnzeige("DE02120300000000202051")).toBe("DE02 1203 0000 0000 2020 51");
  });

  it("zeigt einen ungültigen alten deutschen Wert, wie er gespeichert ist", () => {
    // Weder Buchstabenfilter noch Kappung: Ein Speichern ohne Anfassen ändert ihn nicht (#914)
    expect(ibanAnzeige("DE89X3704")).toBe("DE89 X370 4");
    expect(ibanAnzeige("DE12345678901234567890123")).toBe("DE12 3456 7890 1234 5678 9012 3");
  });

  it("zeigt IBANs anderer Länder, wie sie gespeichert sind", () => {
    expect(ibanAnzeige("AT611904300234573201")).toBe("AT611904300234573201");
    expect(ibanAnzeige("GB29NWBK60161331926819")).toBe("GB29NWBK60161331926819");
  });
});

describe("ibanCaret", () => {
  it("setzt die Schreibmarke hinter dasselbe Zeichen, wenn Leerzeichen dazukommen", () => {
    // Das „3“ steht vor der Umformung an Position 5, danach hinter dem Leerzeichen an Position 6
    expect(ibanCaret("DE893", 5, "DE89 3")).toBe(6);
    expect(ibanCaret("DE8937040044", 12, "DE89 3704 0044")).toBe(14);
    expect(ibanCaret("DE89 3704 00", 4, "DE89 3704 00")).toBe(4);
  });

  it("lässt die Schreibmarke stehen, wenn der Wert sich nicht verschiebt", () => {
    expect(ibanCaret("GB29 NWBK", 5, "GB29 NWBK")).toBe(5);
    // Nur Großbuchstaben ändern nichts an der Position
    expect(ibanCaret("gb29 nwbk", 5, "GB29 NWBK")).toBe(5);
    expect(ibanCaret("DE89", 99, "DE89")).toBe(4);
  });
});

describe("IbanInput", () => {
  it("zeigt die IBAN, wie sie übergeben ist, und nimmt die Eigenschaften des Felds mit", () => {
    const html = renderToStaticMarkup(
      createElement(IbanInput, { value: "DE89 3704 0044", onChange: () => {}, name: "iban", placeholder: "DE00 0000 0000 0000 0000 00", className: "mono" }),
    );
    expect(html).toContain('value="DE89 3704 0044"');
    expect(html).toContain('name="iban"');
    expect(html).toContain('placeholder="DE00 0000 0000 0000 0000 00"');
  });
});
