import { describe, expect, it } from "vitest";
import { erloesGegenVortrag, vorgetrageneRechnung, vortragOhneRechnung } from "./euer-vortrag.ts";
import { ACCOUNTS } from "./posting.ts";

const soll = (account: string, debit: number) => ({ account, debit, credit: 0 });
const haben = (account: string, credit: number) => ({ account, debit: 0, credit });

describe.each([
  ["SKR03", "1760", "1767"],
  ["SKR04", "3810", "3817"],
] as const)("Vorgetragene Rechnung %s", (kr, nichtFaellig, euUst) => {
  const a = ACCOUNTS[kr];

  it.each([
    ["19 %", 1900, 10_000, 1_900],
    ["7 %", 700, 10_000, 700],
    // 33,35 € zu 7 % sind 2,3345 €: Je nach Rundung der Positionen weist die Rechnung einen Cent mehr oder weniger aus
    ["7 %, einen Cent aufgerundet", 700, 3_335, 234],
    ["7 %, einen Cent abgerundet", 700, 3_335, 232],
  ] as const)("Steuer zu %s: 9000 steht für den Erlös", (_, satz, netto, steuer) => {
    expect(vorgetrageneRechnung(kr, [soll(a.forderungen, netto + steuer), haben("9000", netto), haben(nichtFaellig, steuer)])).toEqual([
      haben(a.erloese[satz], netto),
      haben(nichtFaellig, steuer),
    ]);
  });

  it("Eine vorgetragene Gutschrift ergibt dieselben Konten im Soll", () => {
    expect(vorgetrageneRechnung(kr, [soll("9000", 10_000), soll(nichtFaellig, 1_900), haben(a.forderungen, 11_900)])).toEqual([
      soll(a.erloese[1900], 10_000),
      soll(nichtFaellig, 1_900),
    ]);
  });

  it("Debitor brutto an 9008 und die Steuer an 9000 ergeben zusammen das Netto", () => {
    const zeilen = vorgetrageneRechnung(kr, [soll("10001", 11_900), haben("9008", 11_900), soll("9000", 1_900), haben(nichtFaellig, 1_900)]);
    expect(zeilen).toEqual([haben(a.erloese[1900], 11_900), soll(a.erloese[1900], 1_900), haben(nichtFaellig, 1_900)]);
  });

  it.each([
    ["Brutto ohne Steuer, auch bei Kleinunternehmern", [soll(a.forderungen, 11_900), haben("9000", 11_900)]],
    ["Debitor brutto an 9008", [soll("10001", 11_900), haben("9008", 11_900)]],
    ["19 % und steuerfrei gemischt", [soll(a.forderungen, 11_900), haben("9000", 10_950), haben(nichtFaellig, 950)]],
    ["Zwei Cent neben dem Satz", [soll(a.forderungen, 11_902), haben("9000", 10_000), haben(nichtFaellig, 1_902)]],
    ["Steuer eines anderen EU-Landes", [soll(a.forderungen, 11_900), haben("9000", 10_000), haben(euUst, 1_900)]],
  ])("%s: Die Rechnung ergibt sich nicht, der Hinweis nennt die Einnahme", (_, zeilen) => {
    expect(vorgetrageneRechnung(kr, zeilen)).toBeNull();
    expect(vortragOhneRechnung(kr, "2026-01-01", zeilen)).toEqual({
      text: "Zahlungen auf Forderungen aus dem Saldenvortrag vom 01.01.2026 zählen nicht als Einnahme: Er weist keine Umsatzsteuer aus, die mit 19 % oder 7 % zum ganzen Betrag passt. Kläre die Beträge mit deiner Steuerberatung.",
      zeile: "einnahmenSteuerpflichtig",
    });
  });

  it.each([
    ["brutto", [soll("9000", 11_900), haben(a.verbindlichkeiten, 11_900)]],
    ["mit Vorsteuer, Kreditor", [soll("9000", 10_000), soll(a.vorsteuer[1900], 1_900), haben("70001", 11_900)]],
  ])("Verbindlichkeit %s: Der Aufwand ergibt sich nicht, der Hinweis nennt die Ausgabe", (_, zeilen) => {
    expect(vorgetrageneRechnung(kr, zeilen)).toBeNull();
    expect(vortragOhneRechnung(kr, "2026-01-01", zeilen)).toEqual({
      text: "Zahlungen auf Verbindlichkeiten aus dem Saldenvortrag vom 01.01.2026 zählen nicht als Ausgabe: Er nennt den Aufwand nicht. Kläre die Beträge mit deiner Steuerberatung.",
      zeile: "vorsteuer",
    });
  });

  it("Erlöse gegen den Saldenvortrag zählen mit Vorzeichen, andere Buchungen nicht", () => {
    const nachbuchung = [soll("9000", 11_900), haben(a.erloese[1900], 10_000), haben(a.ust[1900], 1_900)];
    expect(erloesGegenVortrag(kr, nachbuchung)).toBe(10_000);
    expect(erloesGegenVortrag(kr, [haben("9000", 11_900), soll(a.erloese[1900], 10_000), soll(a.ust[1900], 1_900)])).toBe(-10_000);
    expect(erloesGegenVortrag(kr, [soll(a.bank, 11_900), haben(a.erloese[1900], 10_000), haben(a.ust[1900], 1_900)])).toBe(0);
    expect(erloesGegenVortrag(kr, [soll(a.forderungen, 11_900), haben("9000", 10_000), haben(nichtFaellig, 1_900)])).toBe(0);
  });
});
