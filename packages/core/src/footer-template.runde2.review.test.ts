import { describe, expect, it } from "vitest";
import { customFooter, footerValues } from "./footer-template.ts";

const values = footerValues({ name: "Testfirma", strasse: "Weg 1", plz: "20095", ort: "Hamburg", email: "a@example.org", steuernummer: "12/345/67890" });

describe("Pfad hinter \\| in der Fußzeile mit bündigen Werten (#2102, TDD-Review Runde 2, Gegenprobe)", () => {
  it("lässt einen Pfad direkt hinter \\| wörtlich, wie hinter dem Trenner und wie bisher", () => {
    expect(customFooter(["Ablage\\|C:\\Daten\\_alt"], values, { alignValues: true })).toEqual([["Ablage|C:\\Daten\\_alt"]]);
    expect(customFooter(["Ablage | C:\\Daten\\_alt"], values, { alignValues: true })).toEqual([["Ablage C:\\Daten\\_alt"]]);
  });
});
