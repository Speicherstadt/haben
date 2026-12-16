import { describe, expect, it } from "vitest";
import { customFooterRows, footerValues } from "./footer-template.ts";

const values = footerValues({
  name: "Testfirma",
  strasse: "Musterstraße 1",
  plz: "93047",
  ort: "Regensburg",
  email: "rechnung@example.com",
  steuernummer: "198/113/10010",
});
const plain = { bold: false, italic: false, underline: false };

describe("Bereich in Backticks direkt hinter \\| in der Fußzeile (#2102, TDD-Review, konstruiert)", () => {
  it("liest den Strich im Bereich als Text, auch wenn davor ein Pfad mit \\| steht", () => {
    // Wie ohne Pfad davor: customFooterRows(["a\\|`b|c`"]) ergibt eine Zeile „a|b|c“ ohne Trenner
    expect(customFooterRows(["a\\|`b|c`"], values, { alignValues: true })[0]).toEqual([{ runs: [{ text: "a|b|c", ...plain }] }]);
    expect(customFooterRows(["C:\\a\\|`b|c`"], values, { alignValues: true })[0]).toEqual([{ runs: [{ text: "C:\\a|b|c", ...plain }] }]);
  });
});
