import { legacyAccountKindOf } from "@haben/core";
import { describe, expect, it } from "vitest";
import gutschriften from "../../test-fixtures/sevdesk/buchhaltung-2.0/belege-credit-debit.json" with { type: "json" };
import steuerregel from "../../test-fixtures/sevdesk/buchhaltung-2.0/belege-steuerregel.json" with { type: "json" };
import wiederkehrend from "../../test-fixtures/sevdesk/buchhaltung-2.0/beleg-wiederkehrend-rv.json" with { type: "json" };
import { sevAccountCategory, sevDatevNumbers } from "./kategorie.ts";
import { sevVoucherPosSchema } from "./types.ts";

/*
 * Buchhaltungsversion 2.0 (#472): Die Position trägt ihr Buchungskonto ganz (`accountDatev`), number03 nach SKR03, number
 * nach SKR04. Kategorie und Kontoart folgen daraus wie aus dem Kontostamm von 1.0. Konten aus den Testdateien; Privates und
 * Darlehen kommen dort nicht vor, ihre Nummern stehen im DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 11175).
 */

type Datev = { id: string | number; number?: string | number | null; number03?: string | number | null };

/** Buchungskonten aller Positionen einer Testdatei, je Kennung einmal */
function accounts(file: { positions: unknown[] }[]): Map<string, Datev> {
  const out = new Map<string, Datev>();
  for (const voucher of file) {
    for (const raw of voucher.positions) {
      const account = sevVoucherPosSchema.parse(raw).accountDatev;
      if (account) out.set(String(account.id), account);
    }
  }
  return out;
}

const steuer = accounts(steuerregel);
const vorlagen = accounts(wiederkehrend);
const credit = accounts(gutschriften);

const category = (account: Datev) => sevAccountCategory([sevDatevNumbers(account)]);
const kind = (account: Datev) => legacyAccountKindOf([sevDatevNumbers(account)]);

describe("Kategorie aus accountDatev", () => {
  it("liest number03 als SKR03 und number als SKR04", () => {
    expect(sevDatevNumbers(steuer.get("4279")!)).toEqual({ skr03: "4964", skr04: "6837" });
    expect(sevDatevNumbers({ number: 6837, number03: null })).toEqual({ skr03: null, skr04: "6837" });
  });

  it("Aufwandskonten aus den Testdateien: Ausgabenkategorie nach beiden Nummern", () => {
    expect(category(steuer.get("4279")!)).toMatchObject({ art: "ausgabe", kategorie: "software" });
    expect(category(steuer.get("3939")!)).toMatchObject({ art: "ausgabe", kategorie: "wareneinkauf" });
    expect(category(vorlagen.get("4171")!)).toMatchObject({ art: "ausgabe", kategorie: "miete" });
  });

  it.each([
    ["SKR03", { number03: "4964", number: null }],
    ["SKR04", { number03: null, number: "6837" }],
  ])("eine Nummer reicht, %s", (_, numbers) => {
    expect(category({ id: "4279", ...numbers })).toMatchObject({ kategorie: "software" });
  });

  it("ohne Nummer, nur als Verweis, oder mit Widerspruch: Sonstiges wie bisher", () => {
    expect(category({ id: "4279" })).toBeNull();
    expect(category({ id: "4279", number03: "4964", number: "6530" })).toBeNull();
    // In belege-credit-debit.json ist number03 maskiert: keine Nummer, die etwas sagt
    expect(category(credit.get("4279")!)).toBeNull();
  });

  it("Anlagekonto und Erlöskonto", () => {
    expect(category({ id: "1", number03: "0320", number: "0520" })).toMatchObject({ art: "anlage" });
    expect(category({ id: "2", number03: "8400", number: "4400" })).toEqual({ art: "erloes", name: "Erlöse" });
  });
});

describe("Kontoart aus accountDatev", () => {
  it("Aufwandskonto: weder Privat noch Darlehen noch Umsatzsteuer", () => {
    expect(kind(steuer.get("4279")!)).toBeNull();
  });

  it.each([
    ["SKR03", "number03"],
    ["SKR04", "number"],
  ] as const)("Umsatzsteuer-Vorauszahlung, Privatentnahme und Darlehen, %s", (kr, field) => {
    // Konto 3492 aus belege-credit-debit.json: number 3820, number03 dort maskiert
    const ust = credit.get("3492")!;
    const numbers = { SKR03: { ust: "1780", privat: "1800", darlehen: "0640" }, SKR04: { ust: String(ust.number), privat: "2100", darlehen: "3160" } }[kr];
    const only = (value: string) => ({ id: "x", number: null, number03: null, [field]: value });
    expect(kind(only(numbers.ust))).toBe("umsatzsteuer");
    expect(kind(only(numbers.privat))).toBe("privat");
    expect(kind(only(numbers.darlehen))).toBe("darlehen");
    expect(category(only(numbers.privat))).toMatchObject({ art: "neutral", kontoart: "privat", name: "Privatentnahmen" });
  });

  it("beide Nummern gesetzt: müssen dieselbe Art ergeben", () => {
    expect(kind({ id: "x", number03: "1800", number: "2100" })).toBe("privat");
    expect(kind({ id: "x", number03: "1800", number: "3160" })).toBeNull();
  });
});
