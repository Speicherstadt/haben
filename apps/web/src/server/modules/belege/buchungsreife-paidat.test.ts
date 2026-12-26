import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://haben:***@localhost:5432/haben_unit";
  process.env.BETTER_AUTH_SECRET ??= "x".repeat(32);
  process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
  process.env.HABEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
});

import { bookingIssueList } from "./buchungsreife.ts";
import type { Document, DocumentAmount } from "./documents.ts";
import type { Belegposition } from "./positionen.ts";

const baseDoc = (overrides: Partial<Document> = {}): Document =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    sha256: "a".repeat(64),
    filename: "beleg.pdf",
    mimeType: "application/pdf",
    size: 100,
    supplierName: "Muster GmbH",
    supplierUstId: "",
    supplierContactId: null,
    invoiceNumber: "RE-1",
    documentDate: "2026-06-15",
    dueDate: null,
    serviceFrom: null,
    serviceTo: null,
    category: null,
    ownAccountId: null,
    kost1Id: null,
    kost2Id: null,
    payment: "bank",
    paidAt: null,
    note: "",
    privateShare: 0,
    vorsteuerAbzug: true,
    vorsteuerAnteil: null,
    erstattetBezahltes: false,
    teilleistungen13b: false,
    averageTaxRateApplies: false,
    reverseCharge: null,
    asset: null,
    currency: "EUR",
    exchangeRate: null,
    exchangeRateSource: null,
    exchangeRateDate: null,
    net: 10_000,
    tax: 1_900,
    gross: 11_900,
    statedGross: null,
    status: "neu",
    lockedAt: null,
    uploadedAt: new Date("2026-06-15T10:00:00Z"),
    updatedAt: new Date("2026-06-15T10:00:00Z"),
    extraction: null,
    extractionStatus: "fertig",
    extractionError: null,
    extractionQueuePosition: null,
    extractedBy: null,
    externalSource: null,
    externalId: null,
    replacesDocumentId: null,
    recurringDocumentId: null,
    recurringPeriod: null,
    ...overrides,
  }) as Document;

const amount = (): DocumentAmount =>
  ({
    id: "00000000-0000-4000-8000-000000000010",
    documentId: "00000000-0000-4000-8000-000000000001",
    taxRate: 1900,
    net: 10_000,
    tax: 1_900,
    vorsteuerAnteil: null,
    originalNet: null,
    originalTax: null,
  }) as DocumentAmount;

const position = (): Belegposition => ({
  position: 1,
  category: "kfzBetrieb",
  ownAccountId: null,
  kost1Id: null,
  kost2Id: null,
  taxRate: 1900,
  net: 5_000,
  tax: 950,
  description: "",
  originalNet: null,
});

// „Bezahlt am“ (#3625): dieselbe Regel wie am Schema, auch wenn ein Entwurf an ihr vorbei in die Buchungsprüfung kommt
describe("Buchungsreife: „Bezahlt am“ (#3625)", () => {
  it("meldet es an einer anderen Zahlungsart", () => {
    const issues = bookingIssueList(baseDoc({ payment: "bank", paidAt: "2027-01-04" }), [amount()], "2026-06-20", [position()]);
    expect(issues).toContainEqual({ text: "„Bezahlt am“ gibt es nur bei „Privat bezahlt (Privateinlage)“" });
  });

  it("meldet einen Tag vor dem Belegdatum am Feld paidAt", () => {
    const issues = bookingIssueList(baseDoc({ payment: "privat", paidAt: "2026-06-14" }), [amount()], "2026-06-20", [position()]);
    expect(issues).toContainEqual({ text: "„Bezahlt am“ darf nicht vor dem Belegdatum liegen", feld: "paidAt" });
  });

  it("lässt heute und frühere Tage bei privat bezahlt zu", () => {
    const issues = bookingIssueList(baseDoc({ payment: "privat", paidAt: "2026-06-20" }), [amount()], "2026-06-20", [position()]);
    expect(issues.filter((i) => i.text.includes("Bezahlt am"))).toEqual([]);
    const frueher = bookingIssueList(baseDoc({ payment: "privat", paidAt: "2026-06-16" }), [amount()], "2026-06-20", [position()]);
    expect(frueher.filter((i) => i.text.includes("Bezahlt am"))).toEqual([]);
  });

  it("meldet einen Tag in der Zukunft am Feld paidAt", () => {
    const issues = bookingIssueList(baseDoc({ payment: "privat", paidAt: "2026-06-21" }), [amount()], "2026-06-20", [position()]);
    expect(issues).toContainEqual({ text: "„Bezahlt am“ darf nicht in der Zukunft liegen", feld: "paidAt" });
  });
});

describe("Buchungsreife: Belegdatum und Leistung in den Zeiträumen, die Haben kennt", () => {
  const texte = (overrides: Partial<Document>) =>
    bookingIssueList(baseDoc(overrides), [amount()], "2026-06-20", [position()]).filter((i) => i.text.includes("01.01.2000"));

  it("meldet einen Tag außerhalb am jeweiligen Feld", () => {
    expect(texte({ documentDate: "1026-09-15", serviceFrom: "1999-12-31", serviceTo: "2101-01-01" })).toEqual([
      { text: "Belegdatum liegt nicht zwischen dem 01.01.2000 und dem 31.12.2100, bitte das Jahr prüfen", feld: "documentDate" },
      { text: "Leistungsbeginn liegt nicht zwischen dem 01.01.2000 und dem 31.12.2100, bitte das Jahr prüfen", feld: "serviceFrom" },
      { text: "Leistungsende liegt nicht zwischen dem 01.01.2000 und dem 31.12.2100, bitte das Jahr prüfen", feld: "serviceTo" },
    ]);
  });

  it("lässt den ersten und den letzten Tag und fehlende Angaben zu", () => {
    expect(texte({ documentDate: "2000-01-01", serviceTo: "2100-12-31" })).toEqual([]);
    expect(texte({ documentDate: null })).toEqual([]);
  });
});
