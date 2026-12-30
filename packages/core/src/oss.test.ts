import { describe, expect, it } from "vitest";
import { ACCOUNT_NAMES } from "./kontennamen.ts";
import { computeEuer } from "./euer-zahlungen.ts";
import { computeInvoiceTotals } from "./invoice.ts";
import { euerAusZeilen, leereEuerAusJournal } from "./journal-euer.ts";
import { zahlungsAnteil } from "./journal-euer-zahlung.ts";
import { kennzahlenAusJournal } from "./journal-kennzahlen.ts";
import { OSS_SAETZE, ossIssues, ossSaetze } from "./oss-saetze.ts";
import { outgoingTaxClassification, type OutgoingTaxDetails } from "./outgoing-tax.ts";
import { outgoingTaxIssues } from "./outgoing-tax-policy.ts";
import { reservedAccountNumbers } from "./own-accounts.ts";
import { ACCOUNTS, invoicePaymentPosting, invoicePosting, invoiceWriteOffPosting, revenueTaxCode, vatRate } from "./posting.ts";
import { EU_COUNTRIES, treatmentIssues, type OssTreatment } from "./treatment.ts";

// #3657: Rechnungen an Privatkunden im EU-Ausland mit der Steuer des Verbrauchslands (§ 18j UStG)

const at = (land: string, change: Partial<NonNullable<OutgoingTaxDetails["foreignPlace"]>> = {}) => ({ country: land, noForeignVat: false, ...change });

describe("Steuersätze der Mitgliedstaaten", () => {
  it("kennt alle Mitgliedstaaten außer Deutschland, mit lückenlosen Zeiträumen", () => {
    expect(Object.keys(OSS_SAETZE).sort()).toEqual([...EU_COUNTRIES].filter((land) => land !== "DE").sort());
    for (const zeitraeume of Object.values(OSS_SAETZE)) {
      expect(zeitraeume.at(-1)!.bis).toBeNull();
      zeitraeume.slice(1).forEach((z, i) => {
        const tagDanach = new Date(Date.parse(`${zeitraeume[i]!.bis}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
        expect(z.von).toBe(tagDanach);
      });
    }
  });

  it("nimmt den Stand am Tag der Leistung: Österreich ab 01.07.2026 mit 4,9 %", () => {
    expect(ossSaetze("AT", "2026-06-30")).toEqual([2000, 1300, 1000]);
    expect(ossSaetze("at", "2026-07-01")).toEqual([2000, 1300, 1000, 490]);
    expect(ossSaetze("AT", "2025-12-31")).toEqual([]);
    expect(ossSaetze("DE", "2026-07-01")).toEqual([]);
  });

  it.each([
    ["ohne Land", undefined, "2026-07-01", [2000], "bitte das Land angeben"],
    ["ohne Leistungstag", at("AT"), undefined, [2000], "fehlt der Tag der Leistung"],
    ["Inland", at("DE"), "2026-07-01", [1900], "anderen EU-Mitgliedstaat"],
    ["Drittland", at("CH"), "2026-07-01", [810], "anderen EU-Mitgliedstaat"],
    ["Kanaren", at("ES", { postalCode: "35001" }), "2026-07-01", [2100], "Kanarische Inseln gehört nicht"],
    ["vor Beginn der Tabelle", at("AT"), "2025-12-31", [2000], "am 31.12.2025 kennt Haben keine Steuersätze"],
    [
      "fremder Satz",
      at("AT"),
      "2026-06-30",
      [2000, 490, 490],
      "4,9\u00a0% ist am Tag der Leistung kein Umsatzsteuersatz in AT; möglich: 20\u00a0%, 13\u00a0%, 10\u00a0%",
    ],
    ["0 %", at("AT"), "2026-07-01", [0], "0\u00a0% ist am Tag der Leistung kein Umsatzsteuersatz"],
  ] as const)("lehnt ab: %s", (_, place, tag, rates, text) => {
    expect(ossIssues(place, tag, rates)).toEqual([expect.stringContaining(text)]);
    expect(treatmentIssues("oss_leistung", { foreignPlace: place, serviceDate: tag, rates: [...rates] }, "DE")).toEqual(ossIssues(place, tag, rates));
  });

  it("nimmt Normalsatz und ermäßigten Satz auf einer Rechnung", () => {
    expect(ossIssues(at("AT"), "2026-07-01", [2000, 490])).toEqual([]);
  });

  it("öffnet die Satzsperre nur für diese Behandlungen", () => {
    expect(revenueTaxCode(2000, "oss_lieferung")).toBe("OSS");
    expect(() => revenueTaxCode(2000)).toThrow("wird nicht unterstützt");
    expect(() => revenueTaxCode(2000, "eu_sonstige")).toThrow("muss 0 % sein");
    expect(() => vatRate(2000)).toThrow();
  });
});

it("gibt es nicht für Kleinunternehmer und zählt als Umsatz mit Leistungsort im Ausland", () => {
  const details: OutgoingTaxDetails = { exemption: null, ancillary: null, foreignPlace: at("AT"), assetDisposal: false };
  expect(outgoingTaxIssues("oss_lieferung", details, true, "DE")).toEqual([expect.stringContaining("unterstützt Haben für Kleinunternehmer noch nicht")]);
  expect(outgoingTaxIssues("oss_lieferung", details, false, "DE")).toEqual([]);
  expect(outgoingTaxClassification("oss_leistung", details)).toEqual({ kind: "foreign", confirmed: true });
});

// Beispiel aus #3657: 100,00 € netto nach Österreich, dazu 50,00 € zum ermäßigten Satz: 20,00 € + 2,45 € Steuer
const totals = computeInvoiceTotals([
  { quantity: 1000, unitPrice: 10_000, taxRate: 2000 },
  { quantity: 1000, unitPrice: 5_000, taxRate: 490 },
]);
const FAELLE = (["ist", "soll"] as const).flatMap((versteuerung) => [
  ["SKR03", versteuerung, "oss_lieferung", "8320", "1767"] as const,
  ["SKR03", versteuerung, "oss_leistung", "8331", "1728"] as const,
  ["SKR04", versteuerung, "oss_lieferung", "4320", "3817"] as const,
  ["SKR04", versteuerung, "oss_leistung", "4331", "3798"] as const,
]);

describe.each(FAELLE)("Buchung %s, %s, %s", (kr, versteuerung, treatment: OssTreatment, erloes, steuer) => {
  const rechnung = invoicePosting(totals, kr, versteuerung, treatment);
  const saldo = (lines: typeof rechnung, account: string) => lines.filter((l) => l.account === account).reduce((s, l) => s + l.credit - l.debit, 0);

  it("bucht Erlös und Steuer auf die Konten der Art, beide reserviert und benannt", () => {
    expect(totals).toMatchObject({ net: 15_000, tax: 2_245, gross: 17_245 });
    expect([saldo(rechnung, ACCOUNTS[kr].forderungen), saldo(rechnung, erloes), saldo(rechnung, steuer)]).toEqual([-17_245, 15_000, 2_245]);
    expect(new Set(rechnung.map((l) => l.account)).size).toBe(3);
    for (const konto of [erloes, steuer]) {
      expect(reservedAccountNumbers(kr).has(konto)).toBe(true);
      expect(ACCOUNT_NAMES[kr][konto]).toContain("im anderen EU-Land steuerpflichtigen");
    }
  });

  it("meldet in der Voranmeldung nur das Entgelt in Kz 45, mit der Rechnung und nicht mit der Zahlung", () => {
    const zahlung = invoicePaymentPosting(totals, totals.gross, kr, versteuerung, undefined, treatment);
    expect(zahlung).toHaveLength(2);
    const nurKz45 = (...buchungen: (typeof rechnung)[]) =>
      Object.fromEntries(Object.entries(kennzahlenAusJournal(kr, versteuerung, buchungen)).filter(([, betrag]) => betrag !== 0));
    expect(nurKz45(rechnung)).toEqual({ kz45: 15_000 });
    expect(nurKz45(rechnung, zahlung)).toEqual({ kz45: 15_000 });
    const storno = invoicePosting(
      computeInvoiceTotals([
        { quantity: 1000, unitPrice: -10_000, taxRate: 2000 },
        { quantity: 1000, unitPrice: -5_000, taxRate: 490 },
      ]),
      kr,
      versteuerung,
      treatment,
    );
    expect(nurKz45(rechnung, storno)).toEqual({});
    expect(saldo([...rechnung, ...storno], steuer)).toBe(0);
  });

  it("nimmt beim Forderungsausfall die Steuer vom selben Konto zurück", () => {
    const ausfall = invoiceWriteOffPosting("forderungsausfall", totals, totals.gross, kr, versteuerung, treatment);
    expect(saldo([...rechnung, ...ausfall], steuer)).toBe(0);
    expect(kennzahlenAusJournal(kr, versteuerung, [rechnung, ausfall])).toMatchObject({ kz45: 0, kz50: 0 });
  });

  it("zeigt in der EÜR die bezahlte Steuer als Einnahme, aus Journal und Nebenbuch gleich", () => {
    const ohneForderung = rechnung.filter((l) => l.account !== ACCOUNTS[kr].forderungen);
    // Zwei Teilzahlungen: 57,48 € und der Rest
    const teile = [
      { paid: 5_748, bisher: 0 },
      { paid: 11_497, bisher: 5_748 },
    ];
    const summen = teile.map(
      ({ paid, bisher }) => euerAusZeilen(kr, zahlungsAnteil(kr, ohneForderung, totals.gross, paid, bisher), "sonst", leereEuerAusJournal()).zeilen,
    );
    expect(summen).toEqual([{ einnahmenSteuerfrei: 5_748 }, { einnahmenSteuerfrei: 11_497 }]);
    const nebenbuch = computeEuer(
      2026,
      teile.map(({ paid }) => ({ kind: "invoice", date: "2026-07-15", paid, totals, treatment })),
    );
    expect(nebenbuch.einnahmen.filter((z) => z.amount !== 0)).toEqual([expect.objectContaining({ key: "einnahmenSteuerfrei", amount: 17_245 })]);
  });
});
