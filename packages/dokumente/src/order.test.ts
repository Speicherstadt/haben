import { execFileSync, spawnSync } from "node:child_process";
import { DEFAULT_OPTIONS } from "@haben/core";
import { describe, expect, it } from "vitest";
import {
  buildConfirmationPdf,
  buildDeliveryNoteDraftPdf,
  buildDeliveryNotePdf,
  confirmationPdfData,
  deliveryNotePdfData,
  numberedConfirmationPdfData,
} from "./order.ts";
import { mixedRateLines, sampleDocument } from "./samples.ts";

const hasPoppler = spawnSync("pdftotext", ["-v"]).status === 0;

const sample = sampleDocument({ lines: mixedRateLines });
const quote = {
  number: "AN-2026-004",
  issueDate: "2026-09-20",
  validUntil: "2026-10-20",
  seller: sample.seller,
  buyer: sample.buyer,
  lines: sample.lines,
  totals: sample.totals,
};

describe("Auftragsbestätigung und Lieferschein", () => {
  it("Auftragsbestätigung: Bezug aufs Angebot, Auftragssumme, Dank statt Gültigkeit", async () => {
    const data = confirmationPdfData(quote, "2026-09-25");
    expect(data.title).toBe("Auftragsbestätigung");
    expect(data.meta.slice(0, 2)).toEqual([
      { label: "Datum", value: "25.09.2026" },
      { label: "Zu Angebot", value: "AN-2026-004 (20.09.2026)" },
    ]);
    expect(data.meta.map((m) => m.label)).not.toContain("Gültig bis");
    expect(data.totals.gross.label).toBe("Auftragssumme");
    expect(data.payment).toMatch(/^Vielen Dank für Ihren Auftrag/);
    expect(confirmationPdfData({ ...quote, language: "en" }, "2026-09-25").title).toBe("Order confirmation");
    expect(Buffer.from((await buildConfirmationPdf(quote, "2026-09-25")).subarray(0, 5)).toString()).toBe("%PDF-");
  });

  it("Festgeschriebene Bestätigung führt eine eigene Nummer und den Angebotsbezug nur bei Übernahme", () => {
    const direct = { ...quote, number: "AB-2026-001", issueDate: "2026-09-25" };
    expect(numberedConfirmationPdfData(direct).meta.slice(0, 2)).toEqual([
      { label: "Bestätigungsnummer", value: "AB-2026-001" },
      { label: "Datum", value: "25.09.2026" },
    ]);
    const { meta } = numberedConfirmationPdfData({
      ...direct,
      quoteReference: { number: quote.number, issueDate: quote.issueDate },
    });
    expect(meta).toContainEqual({ label: "Zu Angebot", value: "AN-2026-004 (20.09.2026)" });
    expect(meta.map(({ label }) => label)).not.toContain("Gültig bis");
  });

  it("druckt den eigenen Satz unter der Summe statt des Danks, auf Abruf wie festgeschrieben (#4387)", () => {
    const eigen = { ...quote, closingText: "Wir bestätigen den Auftrag." };
    expect(confirmationPdfData(eigen, "2026-09-25").payment).toBe("Wir bestätigen den Auftrag.");
    expect(numberedConfirmationPdfData(eigen).payment).toBe("Wir bestätigen den Auftrag.");
  });

  it("Lieferschein: Mengen ohne Preise, Feld für die Unterschrift", async () => {
    const doc = {
      reference: { kind: "rechnung" as const, number: "2026-034", issueDate: "2026-10-02" },
      deliveryDate: "2026-09-30",
      date: "2026-10-02",
      seller: sample.seller,
      buyer: sample.buyer,
      lines: sample.lines,
    };
    const data = deliveryNotePdfData(doc);
    expect(data.title).toBe("Lieferschein");
    expect(data.meta).toContainEqual({ label: "Zu Rechnung", value: "2026-034 (02.10.2026)" });
    expect(data.lines[0]).toMatchObject({ description: "Workshop „Buchhaltung für Freiberufler“", quantity: "2 Tag", unitPrice: "", net: "" });
    expect(data.totals).toBeNull();
    expect(JSON.stringify(data)).not.toContain("€");
    expect(Buffer.from((await buildDeliveryNotePdf(doc)).subarray(0, 5)).toString()).toBe("%PDF-");
  });

  it("Lieferschein: Text zur Position unter der Bezeichnung, wie auf Rechnung und Angebot", async () => {
    const [first, ...rest] = sample.lines;
    const doc = {
      reference: { kind: "angebot" as const, number: "AN-2026-004", issueDate: "2026-09-20" },
      deliveryDate: "2026-09-30",
      date: "2026-09-25",
      seller: sample.seller,
      buyer: sample.buyer,
      lines: [{ ...first!, detail: "  Agenda nach Abstimmung\nzwei Tage vor Ort " }, ...rest],
    };
    const data = deliveryNotePdfData(doc);
    expect(data.lines[0]?.detail).toBe("Agenda nach Abstimmung\nzwei Tage vor Ort");
    expect(data.lines[1]?.detail).toBeNull();
    expect(Buffer.from((await buildDeliveryNotePdf(doc)).subarray(0, 5)).toString()).toBe("%PDF-");
  });
  // Lieferschein als eigener Beleg zur Auftragsbestätigung (#2479): eigene Nummer in Kerndaten und Titel, Bezug auf die Bestätigung
  it("Lieferschein mit eigener Nummer zur Auftragsbestätigung und als Entwurf", async () => {
    const doc = {
      number: "LS-2026-003",
      reference: { kind: "auftragsbestaetigung" as const, number: "AB-2026-004", issueDate: "2026-09-20" },
      deliveryDate: "2026-09-30",
      date: "2026-10-02",
      seller: sample.seller,
      buyer: sample.buyer,
      lines: sample.lines,
    };
    const data = deliveryNotePdfData(doc);
    expect(data.docTitle).toBe("Lieferschein LS-2026-003");
    expect(data.meta.slice(0, 2)).toEqual([
      { label: "Lieferscheinnummer", value: "LS-2026-003" },
      { label: "Datum", value: "02.10.2026" },
    ]);
    expect(data.meta).toContainEqual({ label: "Zu Auftragsbestätigung", value: "AB-2026-004 (20.09.2026)" });
    const en = deliveryNotePdfData({ ...doc, language: "en" }).meta;
    expect(en[0]).toEqual({ label: "Delivery note number", value: "LS-2026-003" });
    expect(en).toContainEqual({ label: "Order confirmation", value: "AB-2026-004 (20 Sept 2026)" });
    const { number: _number, ...draft } = doc;
    const entwurf = await buildDeliveryNoteDraftPdf(draft);
    expect(entwurf.filename).toBe("Lieferschein-Entwurf-2026-10-02.pdf");
    expect(Buffer.from(entwurf.pdf.subarray(0, 5)).toString()).toBe("%PDF-");
  });

  const abruf = {
    number: "LS-2026-004",
    reference: { kind: "auftragsbestaetigung" as const, number: "AB-2026-004", issueDate: "2026-09-20" },
    deliveryDate: "2026-09-30",
    date: "2026-10-02",
    seller: sample.seller,
    buyer: sample.buyer,
    lines: sample.lines,
  };

  it("Lieferschein: Einleitung über den Positionen, ohne Text keine", () => {
    expect(deliveryNotePdfData({ ...abruf, intro: " Ihr Abruf *4711* " })).toMatchObject({ intro: "Ihr Abruf *4711*" });
    expect(deliveryNotePdfData(abruf)).toMatchObject({ intro: null, introBlocks: null });
  });

  it("Lieferschein: Die Gestaltung schaltet das Feld für die Unterschrift ab, ab Werk steht es da", () => {
    expect(deliveryNotePdfData(abruf)).toHaveProperty("signature");
    expect(deliveryNotePdfData({ ...abruf, options: DEFAULT_OPTIONS })).toHaveProperty("signature");
    expect(deliveryNotePdfData({ ...abruf, options: { ...DEFAULT_OPTIONS, receiptConfirmation: false } })).not.toHaveProperty("signature");
  });

  it.skipIf(!hasPoppler)("Lieferschein: Blatt mit Einleitung, ohne Unterschrift; lange Angaben brechen neben ihrer Beschriftung um", async () => {
    const pdf = await buildDeliveryNotePdf({
      ...abruf,
      intro: "Ihr Abruf 4711",
      deliveryAddress: { name: "Muster Süd GmbH, Wareneingang", strasse: "Anna-Muster-Str. 9", plz: "76185", ort: "Karlsruhe", land: "DE" },
      layout: { id: "klar", optionen: {} },
      options: { ...DEFAULT_OPTIONS, receiptConfirmation: false },
    });
    const text = execFileSync("pdftotext", ["-layout", "-", "-"], { input: Buffer.from(pdf) }).toString();
    expect(text.indexOf("Ihr Abruf 4711")).toBeGreaterThan(-1);
    expect(text.indexOf("Ihr Abruf 4711")).toBeLessThan(text.indexOf("Beschreibung"));
    expect(text).not.toContain("Unterschrift");
    expect(text).toMatch(/Zu Auftragsbestätigung +AB-2026-004/);
    expect(text).toMatch(/Lieferanschrift +Muster Süd GmbH,/);
    expect(text).toContain("Anna-Muster-Str. 9,");
  });

  it.skipIf(!hasPoppler)("Infoblock: Das Komma am Zeilenende einer umbrochenen Angabe steht nicht über den rechten Rand hinaus", async () => {
    const pdf = await buildDeliveryNotePdf({
      ...abruf,
      deliveryAddress: { name: "Muster Süd GmbH, Wareneingang", strasse: "Anna-Muster-Str. 9", plz: "76185", ort: "Karlsruhe", land: "DE" },
      layout: { id: "klar", optionen: {} },
      options: DEFAULT_OPTIONS,
    });
    const bbox = execFileSync("pdftotext", ["-bbox", "-", "-"], { input: Buffer.from(pdf) }).toString();
    const rechts = (wort: string) => Number(new RegExp(`xMax="([0-9.]+)"[^>]*>${wort}</word>`).exec(bbox)?.[1]);
    // Rechtsbündig: Die Zeilen mit Komma enden dort, wo die letzte Zeile der Anschrift („76185 Karlsruhe“) endet
    const rand = rechts("Karlsruhe");
    const zeilenenden = [...bbox.matchAll(/xMax="([0-9.]+)"[^>]*>[^<]*,<\/word>/g)].map((t) => Number(t[1]));
    expect(zeilenenden.length).toBeGreaterThan(0);
    expect(Math.max(...zeilenenden)).toBeCloseTo(rand, 1);
  });

  // Freier Lieferschein ohne Auftragsbestätigung (#390), etwa für ein Leihgerät: ohne Bezugszeile
  it("Lieferschein ohne vorausgehenden Beleg nennt keinen Bezug", async () => {
    const doc = { number: "LS-2026-005", deliveryDate: "2026-10-05", date: "2026-10-05", seller: sample.seller, buyer: sample.buyer, lines: sample.lines };
    const data = deliveryNotePdfData(doc);
    expect(data.docTitle).toBe("Lieferschein LS-2026-005");
    expect(data.meta).toEqual([
      { label: "Lieferscheinnummer", value: "LS-2026-005" },
      { label: "Datum", value: "05.10.2026" },
      { label: "Lieferdatum", value: "05.10.2026" },
      { label: "Kundennummer", value: "K-1007" },
    ]);
    const { number: _number, ...draft } = doc;
    expect((await buildDeliveryNoteDraftPdf(draft)).filename).toBe("Lieferschein-Entwurf-2026-10-05.pdf");
  });

  // Korrektur eines festgeschriebenen Lieferscheins (#2711): Sie nennt den ersetzten mit Nummer und Datum
  it("Lieferschein als Korrektur nennt den ersetzten Lieferschein", () => {
    const doc = {
      number: "LS-2026-004",
      reference: { kind: "auftragsbestaetigung" as const, number: "AB-2026-004", issueDate: "2026-09-20" },
      replaces: { number: "LS-2026-003", date: "2026-10-02" },
      deliveryDate: "2026-09-30",
      date: "2026-10-05",
      seller: sample.seller,
      buyer: sample.buyer,
      lines: sample.lines,
    };
    expect(deliveryNotePdfData(doc).meta).toContainEqual({ label: "Korrektur zu", value: "Lieferschein LS-2026-003 (02.10.2026)", group: "referenz" });
    expect(deliveryNotePdfData({ ...doc, language: "en" }).meta).toContainEqual({
      label: "Correction to",
      value: "Delivery note LS-2026-003 (2 Oct 2026)",
      group: "referenz",
    });
  });

  // Lieferschein bei Leistung über mehrere Tage: Zeitraum statt nur das Ende als Lieferdatum (#1865)
  describe("Lieferschein: Leistungszeitraum (#1865)", () => {
    const doc = {
      reference: { kind: "rechnung" as const, number: "2026-034", issueDate: "2026-10-02" },
      deliveryDate: "2026-09-30",
      date: "2026-10-02",
      seller: sample.seller,
      buyer: sample.buyer,
      lines: sample.lines,
    };

    it("zeigt bei Beginn vor dem Ende den Zeitraum statt des Lieferdatums", () => {
      const { meta } = deliveryNotePdfData({ ...doc, serviceFrom: "2026-09-29" });
      expect(meta).toContainEqual({ label: "Leistungszeitraum", value: "29.–30.09.2026" });
      expect(meta.map((m) => m.label)).not.toContain("Lieferdatum");
    });

    it("über Monatsgrenzen und englisch wie auf Rechnung und Angebot", () => {
      const { meta } = deliveryNotePdfData({ ...doc, deliveryDate: "2026-10-14", serviceFrom: "2026-09-15", language: "en" });
      expect(meta).toContainEqual({ label: "Service period", value: "15 Sept – 14 Oct 2026" });
      expect(deliveryNotePdfData({ ...doc, deliveryDate: "2026-10-14", serviceFrom: "2026-09-15" }).meta).toContainEqual({
        label: "Leistungszeitraum",
        value: "15.09.–14.10.2026",
      });
    });

    it("bleibt beim Lieferdatum, wenn Beginn und Ende auf einen Tag fallen oder der Beginn fehlt", () => {
      for (const serviceFrom of [undefined, "2026-09-30"]) {
        const { meta } = deliveryNotePdfData({ ...doc, ...(serviceFrom ? { serviceFrom } : {}) });
        expect(meta).toContainEqual({ label: "Lieferdatum", value: "30.09.2026" });
        expect(meta.map((m) => m.label)).not.toContain("Leistungszeitraum");
      }
    });
  });
});
