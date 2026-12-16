import { describe, expect, it } from "vitest";
import { abschluss } from "./hgb-abschluss.ts";
import { beschlussErgebnis } from "./gesellschafterbeschluss.ts";

describe.each([
  ["SKR03", "0860", "0868", "4900", "8400"],
  ["SKR04", "2970", "2978", "6300", "4400"],
] as const)("Beschluss %s", (kr, gewinn, verlust, aufwand, erloes) => {
  it("trägt den bisherigen Verlust und den Jahresfehlbetrag gemeinsam vor", () => {
    const r = abschluss(kr, [
      { account: verlust, saldo: 6025000 },
      { account: aufwand, saldo: 3147500 },
    ]);
    expect(beschlussErgebnis(r, kr)).toEqual({ ergebnisvortrag: -6025000, jahresergebnis: -3147500, neuerVortrag: -9172500 });
  });
  it("verrechnet einen Überschuss mit dem Verlustvortrag und erhält Gewinnvorträge", () => {
    const r = abschluss(kr, [
      { account: verlust, saldo: 30000 },
      { account: gewinn, saldo: -5000 },
      { account: erloes, saldo: -60000 },
    ]);
    expect(beschlussErgebnis(r, kr)).toEqual({ ergebnisvortrag: -25000, jahresergebnis: 60000, neuerVortrag: 35000 });
  });
  it("verwendet bei ausgeglichenem Ergebnis keinen Betrag", () =>
    expect(beschlussErgebnis(abschluss(kr, []), kr)).toEqual({ ergebnisvortrag: 0, jahresergebnis: 0, neuerVortrag: 0 }));
});
