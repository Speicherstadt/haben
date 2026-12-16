import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapSevBankumsaetze, sevBankKontoArt } from "./bankumsaetze.ts";
import type { SevCheckAccount, SevCheckAccountTransaction } from "./types.ts";

const fixture = <T>(name: string): T[] =>
  (JSON.parse(readFileSync(new URL(`../../test-fixtures/sevdesk/buchhaltung-1.0/${name}`, import.meta.url), "utf8")) as { objects: T[] }).objects;

const konten = fixture<SevCheckAccount>("check-account.json");
const umsaetze = fixture<SevCheckAccountTransaction>("check-account-transaction.json");

describe("Bankumsätze aus GET /CheckAccountTransaction (Version 1.0)", () => {
  const zeilen = mapSevBankumsaetze(umsaetze, konten);

  it("übernimmt jeden Umsatz, auch offene, private und Umbuchungen ohne Zuordnung", () => {
    expect(zeilen).toHaveLength(umsaetze.length);
    expect(new Set(zeilen.map((z) => z.status))).toEqual(new Set(["100", "200", "300", "350", "400"]));
  });

  it("rechnet Beträge ohne Nullen am Ende in Cent", () => {
    const betrag = (id: string) => zeilen.find((z) => z.externalId === id)!.amount;
    expect(betrag("7102")).toBe(-2380);
    expect(betrag("7104")).toBe(-4999);
    expect(betrag("7108")).toBe(10000);
  });

  it("verbindet die beiden Seiten einer Umbuchung, mit umgekehrtem Vorzeichen", () => {
    const kasse = zeilen.find((z) => z.externalId === "7113")!;
    const bank = zeilen.find((z) => z.externalId === "7114")!;
    expect(kasse.transferId).toBe("7114");
    expect(bank.transferId).toBe("7113");
    expect(kasse.amount + bank.amount).toBe(0);
    expect([kasse.accountKind, bank.accountKind]).toEqual(["offline", "bank"]);
  });

  it("behält zwei gleiche Umsätze mit eigener Kennung beide", () => {
    const gleich = zeilen.filter((z) => z.externalId === "7117" || z.externalId === "7118");
    expect(gleich).toHaveLength(2);
    expect(gleich[0]).toMatchObject({ date: gleich[1]!.date, amount: gleich[1]!.amount, purpose: gleich[1]!.purpose });
  });

  it("nimmt Konto, Währung und Art aus dem Zahlungskonto", () => {
    expect(new Set(zeilen.map((z) => `${z.accountId}:${z.accountKind}:${z.currency}`))).toEqual(
      new Set(["601:bank:EUR", "602:paypal:EUR", "603:offline:EUR", "605:bank:EUR", "606:bank:EUR"]),
    );
  });

  it("liest das Datum aus valueDate ohne Zeitzonenumrechnung", () => {
    expect(zeilen.find((z) => z.externalId === "7108")!.date).toBe("2024-12-30");
  });

  it("nimmt den Buchungstag (entryDate) und hält die Wertstellung (valueDate) daneben", () => {
    // Im Echtkonto lag entryDate ein bis vier Tage nach valueDate; die OpenAPI beschreibt beide Felder widersprüchlich
    const [z] = mapSevBankumsaetze(
      [{ ...umsaetze[0]!, entryDate: "2025-04-30T00:00:00+02:00", valueDate: "2025-05-01T00:00:00+02:00", feeAmount: "-1.5" }],
      konten,
    );
    expect(z).toMatchObject({ date: "2025-04-30", valueDate: "2025-05-01", fee: -150 });
  });

  it("lässt eine Gegen-IBAN ohne gültige Prüfziffer leer, eine gültige bleibt", () => {
    expect(zeilen.every((z) => z.counterpartyIban === null)).toBe(true);
    const [mitIban] = mapSevBankumsaetze([{ ...umsaetze[0]!, payeePayerAcctNo: "DE89 3704 0044 0532 0130 00" }], konten);
    expect(mitIban!.counterpartyIban).toBe("DE89370400440532013000");
  });

  it("lässt gelöschte und doppelt gelieferte Umsätze weg", () => {
    const geloescht = { ...umsaetze[0]!, id: "1", deletedAt: "2025-01-01T00:00:00+01:00" };
    expect(mapSevBankumsaetze([umsaetze[1]!, umsaetze[1]!, geloescht], konten).map((z) => z.externalId)).toEqual([String(umsaetze[1]!.id)]);
  });

  it("ordnet ein Konto ohne Abruf als offline ein, auch ohne Kontostamm", () => {
    expect(sevBankKontoArt(undefined)).toBe("offline");
    expect(sevBankKontoArt({ id: "1", type: "online", bankServer: "PAYPAL" } as SevCheckAccount)).toBe("paypal");
  });
});

describe("Kontostand aus GET /CheckAccount/{id}/getBalanceAtDate (Version 1.0)", () => {
  const staende = JSON.parse(
    readFileSync(new URL("../../test-fixtures/sevdesk/buchhaltung-1.0/check-account-balance-at-date.json", import.meta.url), "utf8"),
  ) as Record<string, { status: number; body: { objects?: unknown } }>;

  it("ist die Summe aller Umsätze bis einschließlich des Tages, gleich welcher Status", () => {
    const zeilen = mapSevBankumsaetze(umsaetze, konten);
    for (const [schluessel, antwort] of Object.entries(staende)) {
      const [konto, tag] = schluessel.split("@") as [string, string];
      if (antwort.status !== 200 || !/^\d{4}-\d\d-\d\d$/.test(tag) || (tag.endsWith("-30") && tag.slice(5, 7) === "02")) continue;
      const summe = zeilen.filter((z) => z.accountId === konto && z.date <= tag).reduce((s, z) => s + z.amount, 0);
      expect(Math.round(Number(antwort.body.objects) * 100), schluessel).toBe(summe);
    }
  });
});
