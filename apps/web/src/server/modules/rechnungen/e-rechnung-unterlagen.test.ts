import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { eRechnungZuGross, MAX_E_RECHNUNG_BYTES } from "./e-rechnung-groesse.ts";

/** Kleinste Datei, die Haben am Inhalt als PDF erkennt; der Text macht jede Datei eindeutig */
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
/** XML ohne Einrückung zwischen den Elementen */
const flach = (xml: unknown) => String(xml).replace(/>\s+</g, "><");

describe("Größe der E-Rechnung (#1279)", () => {
  it("bis 10 MB passt, darüber nennt die Meldung Größe, Grenze und den Ausweg", () => {
    expect(eRechnungZuGross(MAX_E_RECHNUNG_BYTES)).toBeNull();
    expect(eRechnungZuGross(MAX_E_RECHNUNG_BYTES + 1)).toBe(
      "Die E-Rechnung wäre mit den Anhängen 10 MB groß. Die Rechnungsplattform des Bundes nimmt per E-Mail höchstens 10 MB je Rechnung an. Anhänge verkleinern oder „Anhänge in die E-Rechnung“ ausschalten.",
    );
    expect(eRechnungZuGross(12_345_678)).toMatch(/^Die E-Rechnung wäre mit den Anhängen 12,3 MB groß\./);
  });
});

describe.skipIf(!testDatabaseUrl)("Anhänge in die E-Rechnung (Postgres, #1279)", () => {
  let attachments: typeof import("./attachments.ts");
  let invoices: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    attachments = await import("./attachments.ts");
    invoices = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_attachments, invoice_lines, invoices,
      invoice_number_counters, documents, contact_versions, contacts, company, seals, audit_log cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 123456',
              '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    const stammdaten = await import("../stammdaten/index.ts");
    const contact = await stammdaten.createContact(actor, {
      kundennummer: "10001",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "buchhaltung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    contactId = contact.id;
  });

  async function draft(format: "zugferd" | "xrechnung-cii" | "xrechnung-ubl", attachmentsInEInvoice: boolean) {
    return invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format,
      note: "",
      attachmentsInEInvoice,
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
    });
  }

  async function storedXml(id: string): Promise<string> {
    const [row] = await sql`select xml from invoices where id = ${id}`;
    return flach(row!.xml);
  }

  it.each(["zugferd", "xrechnung-cii"] as const)("%s: die Anhänge stehen im CII, gleich benannte mit eindeutigem Dateinamen (BR-DE-22)", async (format) => {
    const { id, attachmentsInEInvoice } = await draft(format, true);
    expect(attachmentsInEInvoice).toBe(true);
    await attachments.addInvoiceAttachment(actor, id, { bytes: pdf("Abnahme Bau 1"), filename: "abnahme.pdf" });
    await attachments.addInvoiceAttachment(actor, id, { bytes: pdf("Abnahme Bau 2"), filename: "abnahme.pdf" });
    await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);

    const xml = await storedXml(id);
    expect(xml).toContain(
      `<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>Anlage 1</ram:IssuerAssignedID><ram:TypeCode>916</ram:TypeCode><ram:Name>abnahme</ram:Name><ram:AttachmentBinaryObject mimeCode="application/pdf" filename="abnahme.pdf">${base64(pdf("Abnahme Bau 1"))}</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument>`,
    );
    expect(xml).toContain(
      `<ram:IssuerAssignedID>Anlage 2</ram:IssuerAssignedID><ram:TypeCode>916</ram:TypeCode><ram:Name>abnahme</ram:Name><ram:AttachmentBinaryObject mimeCode="application/pdf" filename="abnahme (2).pdf">${base64(pdf("Abnahme Bau 2"))}</ram:AttachmentBinaryObject>`,
    );
    // Festgeschrieben und versiegelt wie jede Rechnung
    expect(await sql`select * from haben_integrity_problems()`).toEqual([]);
  });

  it("XRechnung UBL: die Anhänge als AdditionalDocumentReference", async () => {
    const { id } = await draft("xrechnung-ubl", true);
    await attachments.addInvoiceAttachment(actor, id, { bytes: pdf("Leistungsnachweis"), filename: "nachweis.pdf" });
    await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    expect(await storedXml(id)).toContain(
      `<cac:AdditionalDocumentReference><cbc:ID>Anlage 1</cbc:ID><cbc:DocumentDescription>nachweis</cbc:DocumentDescription><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf" filename="nachweis.pdf">${base64(pdf("Leistungsnachweis"))}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`,
    );
  });

  it("ohne den Schalter bleibt das XML ohne Unterlagen, die Anhänge hängen nur an der Rechnung", async () => {
    const { id, attachmentsInEInvoice } = await draft("xrechnung-cii", false);
    expect(attachmentsInEInvoice).toBe(false);
    await attachments.addInvoiceAttachment(actor, id, { bytes: pdf("Abnahme"), filename: "abnahme.pdf" });
    await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    expect(await storedXml(id)).not.toContain("AdditionalReferencedDocument");
    expect(await attachments.listInvoiceAttachments(id)).toHaveLength(1);
  });

  it("zu große Anhänge: das Festschreiben lehnt mit Meldung ab, die Rechnung bleibt Entwurf", async () => {
    const { id } = await draft("xrechnung-cii", true);
    // 8 MB als Base64 sind über 10 MB
    const gross = new Uint8Array(8_000_000);
    gross.set(pdf("groß"));
    await attachments.addInvoiceAttachment(actor, id, { bytes: gross, filename: "gross.pdf" });
    await expect(invoices.finalizeInvoice(actor, id, kleinunternehmerStand)).rejects.toThrow(
      "Die E-Rechnung wäre mit den Anhängen 10,7 MB groß. Die Rechnungsplattform des Bundes nimmt per E-Mail höchstens 10 MB je Rechnung an.",
    );
    const [row] = await sql`select status, number, xml from invoices where id = ${id}`;
    expect(row).toMatchObject({ status: "draft", number: null, xml: null });
  });

  it("Anhänge knapp unter der Vorabgrenze, das fertige XML aber über 10 MB: das Festschreiben lehnt ab", async () => {
    const { id } = await draft("xrechnung-cii", true);
    // 7_497_000 Bytes sind als Base64 9_996_000, unter MAX_E_RECHNUNG_BYTES; mit dem Rest der Rechnung ist das XML darüber
    const knapp = new Uint8Array(7_497_000);
    knapp.set(pdf("knapp"));
    await attachments.addInvoiceAttachment(actor, id, { bytes: knapp, filename: "knapp.pdf" });
    await expect(invoices.finalizeInvoice(actor, id, kleinunternehmerStand)).rejects.toThrow(/^Die E-Rechnung wäre mit den Anhängen 10 MB groß/);
    const [row] = await sql`select status, xml from invoices where id = ${id}`;
    expect(row).toMatchObject({ status: "draft", xml: null });
  });

  it("der Schalter lässt sich am Entwurf ändern und kommt mit in die Rechnungskorrektur", async () => {
    const { id } = await draft("zugferd", false);
    const input = { contactId, issueDate: "2026-09-01", serviceFrom: null, serviceTo: null, paymentTermDays: 14, format: "zugferd" as const, note: "" };
    const lines = [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: 1900 as const }];
    expect((await invoices.updateDraft(actor, id, { ...input, lines, attachmentsInEInvoice: true })).attachmentsInEInvoice).toBe(true);
    await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    const korrektur = await invoices.createCorrection(actor, id, "2026-09-10");
    expect(korrektur.attachmentsInEInvoice).toBe(true);
  });

  it("Kopie, Storno und Ersatzrechnung übernehmen den Schalter nicht (docs/rechnungen-versenden.md)", async () => {
    const { id } = await draft("zugferd", true);
    await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    const kopie = await invoices.copyInvoice(actor, id, "2026-09-10");
    expect(kopie.attachmentsInEInvoice).toBe(false);
    const storno = await invoices.cancelInvoice(actor, id, "2026-09-10");
    expect(storno.attachmentsInEInvoice).toBe(false);
    const ersatz = await invoices.copyInvoice(actor, id, "2026-09-10", { replacement: true });
    expect(ersatz.attachmentsInEInvoice).toBe(false);
  });
});
