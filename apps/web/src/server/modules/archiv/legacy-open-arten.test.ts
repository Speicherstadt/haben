import { describe, expect, it, vi } from "vitest";
import type { LegacySource } from "../../db/schema.ts";

vi.mock("../../db/index.ts", () => ({ db: {}, schema: {} }));
const { hasAsset, namedAccountKinds } = await import("./legacy-open-arten.ts");

/** Was als Beleg übernommen falsch in der EÜR stünde (#3629), alle Beträge erfunden */
type Row = { categoryId: string; name: string; rate: number; net: number; tax: number };
const row = (name: string, net = 100_000, categoryId = "k", tax = 0): Row => ({ categoryId, name, rate: tax ? 1900 : 0, net, tax });
const voucher = (source: LegacySource, positions: Row[], raw: object = {}) => ({
  source,
  direction: "ausgabe" as const,
  raw: raw as Record<string, unknown>,
  positions,
});

describe("Kontoart aus dem Namen der Kategorie", () => {
  const art = (name: string, rechtsform: "einzelunternehmen" | "gmbh" = "einzelunternehmen") =>
    namedAccountKinds(voucher("lexoffice", [row(name)]), rechtsform)?.[0] ?? null;

  it.each([
    ["Privatentnahme", "privat"],
    ["Privatentnahmen allgemein", "privat"],
    ["Privateinlagen", "privat"],
    ["Private Krankenversicherung", "privat"],
    ["Einkommensteuer", "privat"],
    ["Kirchensteuer", "privat"],
    ["Darlehen", "darlehen"],
    ["Darlehen Tilgung", "darlehen"],
    ["Tilgung", "darlehen"],
    ["Geldtransit", "geldtransit"],
    ["Gewerbesteuer", "ertragsteuern"],
    // Kosten, auch wenn der Name Privates oder ein Darlehen nennt
    ["Zinsen Darlehen", null],
    ["Darlehenszinsen", null],
    ["Darlehensgebühren", null],
    ["Private Kfz-Nutzung", null],
    ["Fahrten mit dem Privat-Pkw", null],
    ["Privatanteil Telefon", null],
    ["Werbung Privatkunden", null],
    ["Lohn- und Kirchensteuer", null],
    ["Bürobedarf", null],
  ])("%s: %s", (name, erwartet) => {
    expect(art(name)).toBe(erwartet);
  });

  it("ordnet bei der GmbH ein wie der Abgleich", () => {
    expect(art("Darlehen", "gmbh")).toBe("kapital");
    expect(art("Verrechnungskonto Gesellschafter", "gmbh")).toBe("gesellschafter");
    expect(art("Gewerbesteuer", "gmbh")).toBe("ertragsteuern");
    expect(art("Bürobedarf", "gmbh")).toBeNull();
  });

  it("lässt eine Position mit Umsatzsteuer Ausgabe, auch neben einer ohne", () => {
    expect(namedAccountKinds(voucher("lexoffice", [row("Privatentnahme", 10_000, "k", 1_900), row("Privatentnahme")]), "einzelunternehmen")).toEqual([
      null,
      "privat",
    ]);
  });

  it("liest jede Kategorie eines Betrags und den Schlüssel von Haben", () => {
    const kinds = (source: LegacySource, positions: Row[], raw?: object) => namedAccountKinds(voucher(source, positions, raw), "einzelunternehmen");
    expect(kinds("papierkram-export", [row("", 5_000, "Privatentnahmen allgemein, Unbekanntes")])).toEqual(["privat", null]);
    expect(kinds("fastbill", [row("Unbekanntes")], { CATEGORY: ["Unbekanntes", "Gewerbesteuer"] })).toEqual([null, "ertragsteuern"]);
    expect(kinds("import", [row("Sonstiges", 5_000, "privatentnahme")])).toEqual(["privat"]);
    // sevDesk nennt das Buchungskonto, dort zählt kein Name
    expect(kinds("sevdesk", [row("Privatentnahme")])).toBeNull();
  });

  it("zählt nur Positionen mit Betrag, auch bei Einnahmen", () => {
    expect(namedAccountKinds({ ...voucher("lexoffice", [row("Gewerbesteuer")]), direction: "einnahme" }, "einzelunternehmen")).toEqual(["ertragsteuern"]);
    expect(namedAccountKinds(voucher("lexoffice", [row("Bürobedarf"), row("Privatentnahme", 0)]), "einzelunternehmen")).toEqual([null]);
  });
});

describe("Anlagegut", () => {
  const named = (name: string, net: number, source: LegacySource = "lexoffice", categoryId = "k") =>
    hasAsset(voucher(source, [row(name, net, categoryId, 1)]), new Map());

  it.each([
    ["Maschinen", 300_000, true],
    ["Pkw", 2_000_000, true],
    ["Büroeinrichtung", 100_000, true],
    ["Sonstige Betriebs- und Geschäftsausstattung", 80_001, true],
    // Bis 800 € netto ist der ganze Betrag im Jahr der Anschaffung abziehbar (§ 6 Abs. 2 EStG)
    ["Büroeinrichtung", 80_000, false],
    ["Anschaffungen", 20_000, false],
    ["Anlagevermögen", 20_000, true],
    // Laufende Kosten
    ["Reparatur Maschinen", 300_000, false],
    ["Pkw-Leasing", 300_000, false],
    ["Laufende Fahrzeug-Betriebskosten", 300_000, false],
    ["Software und Lizenzen", 300_000, false],
    ["Bürobedarf", 300_000, false],
  ])("%s über %i Cent: %s", (name, net, erwartet) => {
    expect(named(name, net)).toBe(erwartet);
  });

  it("erkennt den Schlüssel von Haben", () => {
    expect(named("Elektronik/IT", 90_000, "accountable", "anlage")).toBe(true);
    expect(named("Laptop", 90_000, "import", "anlage")).toBe(true);
    expect(named("Laptop", 90_000, "moco", "anlage")).toBe(false);
  });

  it.each([
    ["0210", "0440", true], // Maschinen
    ["0320", "0520", true], // Pkw
    ["0485", "0675", true], // Sammelposten: über fünf Jahre
    ["0480", "0670", false], // GWG
    ["4930", "6815", false],
  ])("sevDesk nach dem Buchungskonto: %s und %s: %s", (number03, number, erwartet) => {
    const raw = { positions: [{ accountDatev: { id: "x", number03, number } }] };
    expect(hasAsset(voucher("sevdesk", [row("", 30_000, "x", 5_700)], raw), new Map())).toBe(erwartet);
  });

  it("sieht eine Anlage neben anderem", () => {
    expect(hasAsset(voucher("lexoffice", [row("Bürobedarf", 5_000), row("Maschinen", 300_000)]), new Map())).toBe(true);
  });
});
