import { describe, expect, it } from "vitest";
import { externalImportSchema } from "./external-schema.ts";
import { checkBelegLinks } from "./external-validation.ts";

/** Verweis einer übernommenen Buchung auf ihren Beleg (#2651), Prüfung ohne Datenbank */
describe("checkBelegLinks", () => {
  const beleg = {
    kind: "invoice",
    type: "purchaseinvoice",
    direction: "ausgabe",
    externalId: "r-1",
    number: "ER-17",
    date: "2026-02-03",
    dueDate: null,
    contactId: null,
    contactName: "Papierhandel Muster",
    currency: "EUR",
    net: 10000,
    tax: 1900,
    gross: 11900,
    taxes: [{ rate: 1900, net: 10000, tax: 1900 }],
    taxType: "net",
    status: "paid",
    payment: { openAmount: 0, paidDate: null, items: [] },
    pdfSha256: "0".repeat(64),
  };
  const angebot = {
    kind: "quote",
    externalId: "a-1",
    number: "AN-3",
    date: "2026-02-01",
    contactId: null,
    contactName: "Papierhandel Muster",
    currency: "EUR",
    net: 10000,
    tax: 1900,
    gross: 11900,
    status: "open",
    pdfSha256: "0".repeat(64),
  };
  const buchung = (externalId: string, verweis?: string) => ({
    kind: "journal",
    externalId,
    ...(verweis === undefined ? {} : { beleg: verweis }),
    date: "2026-02-03",
    description: "Bürobedarf ER-17",
    lines: [
      { account: "4930", debit: 11900, credit: 0 },
      { account: "1600", debit: 0, credit: 11900 },
    ],
  });
  const eintraege = (...entries: unknown[]) =>
    externalImportSchema.parse({
      version: 2,
      source: "Beispiel-Kanzlei",
      kontenrahmen: "SKR03",
      entries: entries.map((e) => JSON.parse(JSON.stringify(e))),
    }).entries;

  it("nimmt einen Beleg aus demselben Paket an, auch nach der Buchung", () => {
    expect(() => checkBelegLinks(eintraege(buchung("j-1", "r-1"), beleg), new Set())).not.toThrow();
  });

  it("nimmt einen Beleg aus einem früheren Paket derselben Quelle an", () => {
    expect(() => checkBelegLinks(eintraege(buchung("j-1", "r-1")), new Set(["r-1"]))).not.toThrow();
  });

  it("lehnt einen unbekannten Beleg ab und nennt die Buchung", () => {
    expect(() => checkBelegLinks(eintraege(beleg, buchung("j-1", "r-1"), buchung("j-2", "r-9")), new Set(["r-2"]))).toThrow(
      "Buchung j-2: Beleg r-9 fehlt in dieser Quelle.",
    );
  });

  it("verweist nur auf Belege, nicht auf ein Angebot oder eine andere Buchung", () => {
    expect(() => checkBelegLinks(eintraege(angebot, buchung("j-1", "a-1")), new Set())).toThrow("Buchung j-1: Beleg a-1 fehlt");
    expect(() => checkBelegLinks(eintraege(buchung("j-1"), buchung("j-2", "j-1")), new Set())).toThrow("Buchung j-2: Beleg j-1 fehlt");
  });

  it("lässt Buchungen ohne Verweis unberührt, auch ohne einen Beleg im Paket", () => {
    expect(() => checkBelegLinks(eintraege(buchung("j-1"), buchung("j-2")), new Set())).not.toThrow();
  });

  it("ohne Verweis bleibt das Feld weg, damit der Payload-Hash früherer Pakete gleich bleibt", () => {
    expect(eintraege(buchung("j-1"))[0]).not.toHaveProperty("beleg");
  });
});
