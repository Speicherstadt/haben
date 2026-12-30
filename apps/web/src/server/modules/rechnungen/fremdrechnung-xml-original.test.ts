import { readEInvoice } from "@haben/dokumente";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pdfWithXml } from "../../test-pdf.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Ausgangsrechnung aus einer reinen E-Rechnung übernehmen (#4203): Die XML-Datei ist das Original und bleibt Byte für Byte
 * erhalten; gebucht wird wie dieselbe Rechnung mit PDF. In SKR03 und SKR04, Ist und Soll.
 */
describe.skipIf(!testDatabaseUrl)("Fremde Ausgangsrechnung als XML übernehmen (Postgres)", () => {
  let foreign: typeof import("./fremdrechnung.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let eRechnung: typeof import("./e-rechnung.ts");
  let storage: typeof import("../../storage.ts");
  let cancellation: typeof import("./invoice-cancellation.ts");
  let textebene: typeof import("../textebene/textebene.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  // Aus dem Beispiel: 100,00 € netto, 19 % Umsatzsteuer
  const xml = readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8");
  const datei = (text: string | Uint8Array) => ({
    bytes: typeof text === "string" ? new TextEncoder().encode(text) : text,
    filename: "rechnung.xml",
    mimeType: "application/xml",
  });

  beforeAll(async () => {
    sql = await setupTestDb();
    foreign = await import("./fremdrechnung.ts");
    contacts = await import("../stammdaten/contacts.ts");
    eRechnung = await import("./e-rechnung.ts");
    storage = await import("../../storage.ts");
    cancellation = await import("./invoice-cancellation.ts");
    textebene = await import("../textebene/textebene.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function company(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 14, '[]'::jsonb)`;
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Bäckerei Kranz",
      strasse: "Marktplatz 3",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return id;
  }

  /** Die bestätigten Angaben, wie das Formular sie aus dem Vorschlag übernimmt */
  async function angaben(contactId: string, file: ReturnType<typeof datei>) {
    const { number, issueDate, dueDate, serviceFrom, serviceTo, taxTreatment, taxes } = await foreign.foreignInvoiceProposal(file);
    return { number, issueDate, dueDate, serviceFrom, serviceTo, taxTreatment, taxes, contactId };
  }

  const buchungen = () =>
    sql`select e.date::text, l.account, l.debit::int, l.credit::int from journal_lines l join journal_entries e on e.id = l.entry_id order by 1, 2, 3, 4`;

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const versteuerung of ["ist", "soll"] as const) {
      it(`bucht wie dieselbe Rechnung mit PDF (${kontenrahmen}, ${versteuerung})`, async () => {
        const pdf = await pdfWithXml(xml);
        const mitPdf = { bytes: pdf, filename: "rechnung.pdf", mimeType: "application/pdf" };
        const alsPdf = await company(kontenrahmen, versteuerung);
        await foreign.adoptForeignInvoiceFile(actor, await angaben(alsPdf, mitPdf), mitPdf, kleinunternehmerStand);
        const erwartet = await buchungen();
        expect(erwartet.length).toBeGreaterThan(0);

        const alsXml = await company(kontenrahmen, versteuerung);
        await foreign.adoptForeignInvoiceFile(actor, await angaben(alsXml, datei(xml)), datei(xml), kleinunternehmerStand);
        expect(await buchungen()).toEqual(erwartet);
      }, 30_000);
    }
  }

  it("bewahrt die Datei Byte für Byte auf und zeigt sie mit ihrer Kodierung", async () => {
    const contactId = await company("SKR03", "soll");
    // Die Datei nennt ISO-8859-1 und ist auch so geschrieben; der gespeicherte Text allein trüge die Angabe ein zweites Mal
    const latin = Buffer.from(xml.replace(/^<\?xml[^>]*\?>\s*/, '<?xml version="1.0" encoding="ISO-8859-1"?>\n'), "latin1");
    const file = datei(new Uint8Array(latin));
    const { id } = await foreign.adoptForeignInvoiceFile(actor, await angaben(contactId, file), file, kleinunternehmerStand);

    const sha256 = createHash("sha256").update(latin).digest("hex");
    const [row] = await sql`select pdf, pdf_sha256, xml_file_sha256, format, note from invoices where id = ${id}`;
    expect(row).toMatchObject({
      pdf: null,
      pdf_sha256: null,
      xml_file_sha256: sha256,
      format: "xrechnung-cii",
      note: "Aus dem Fremdsystem übernommen; die XML-Datei ist das Original.",
    });
    expect((await storage.loadFile(sha256)).equals(latin)).toBe(true);
    const darstellung = await eRechnung.rechnungERechnung(id);
    expect(JSON.stringify(darstellung)).toContain("Netzwerk Hosting GmbH");
    expect(JSON.stringify(darstellung)).not.toContain("Ã");
  }, 30_000);

  it("Storno braucht keine E-Mail des Kunden, obwohl die übernommene Datei eine XRechnung ist", async () => {
    const contactId = await company("SKR03", "soll");
    const file = datei(xml);
    const { id } = await foreign.adoptForeignInvoiceFile(actor, await angaben(contactId, file), file, kleinunternehmerStand);
    const storno = await cancellation.cancelInvoice(actor, id, "2026-10-05");
    expect(storno).toMatchObject({ kind: "storno", format: "zugferd", correctsId: id });
  }, 60_000);

  it("kennzeichnet den offenen Posten für den Bankabgleich als reine XML-Rechnung", async () => {
    const contactId = await company("SKR03", "soll");
    const file = datei(xml);
    const { id } = await foreign.adoptForeignInvoiceFile(actor, await angaben(contactId, file), file, kleinunternehmerStand);
    const { openItems } = await import("../bank/offene-posten.ts");
    expect((await openItems()).find((posten) => posten.id === id)).toMatchObject({ nurXml: true });
  }, 30_000);

  it("der Nachlauf sucht in einer XML-Datei keinen PDF-Text", async () => {
    const contactId = await company("SKR03", "soll");
    const file = datei(xml);
    await foreign.adoptForeignInvoiceFile(actor, await angaben(contactId, file), file, kleinunternehmerStand);
    expect(await textebene.runDueTextebene()).toMatchObject({ ohneDatei: 0 });
  }, 60_000);

  it("lehnt XML ab, das keine E-Rechnung ist, ebenso MINIMUM", async () => {
    const contactId = await company("SKR03", "soll");
    const gueltig = await angaben(contactId, datei(xml));
    await expect(foreign.adoptForeignInvoiceFile(actor, gueltig, datei("<kontoauszug/>"), kleinunternehmerStand)).rejects.toThrow(/keine E-Rechnung/);
    const minimum = xml.replace(/(<(?:\w+:)?GuidelineSpecifiedDocumentContextParameter>\s*<(?:\w+:)?ID>)[^<]*/, "$1urn:factur-x.eu:1p0:minimum");
    expect(await readEInvoice(datei(minimum))).not.toBeNull();
    await expect(foreign.adoptForeignInvoiceFile(actor, gueltig, datei(minimum), kleinunternehmerStand)).rejects.toThrow(/keine E-Rechnung/);
    expect(await sql`select 1 from invoices`).toHaveLength(0);
  }, 30_000);

  it("ANGRIFF: ein XML mit %PDF- im Kommentar geht nicht als PDF durch", async () => {
    const contactId = await company("SKR03", "soll");
    const gueltig = await angaben(contactId, datei(xml));
    const getarnt = xml.replace(/^(<\?xml[^>]*\?>)?/, "$1<!-- %PDF-1.7 -->");
    const { id } = await foreign.adoptForeignInvoiceFile(actor, gueltig, datei(getarnt), kleinunternehmerStand);
    const [row] = await sql`select pdf_sha256, xml_file_sha256, note from invoices where id = ${id}`;
    expect(row).toMatchObject({ pdf_sha256: null, note: "Aus dem Fremdsystem übernommen; die XML-Datei ist das Original." });
  }, 30_000);

  it("ANGRIFF: MINIMUM mit %PDF- im Kommentar wird nicht übernommen", async () => {
    const contactId = await company("SKR03", "soll");
    const gueltig = await angaben(contactId, datei(xml));
    const minimum = xml
      .replace(/(<(?:\w+:)?GuidelineSpecifiedDocumentContextParameter>\s*<(?:\w+:)?ID>)[^<]*/, "$1urn:factur-x.eu:1p0:minimum")
      .replace(/^(<\?xml[^>]*\?>)?/, "$1<!-- %PDF-1.7 -->");
    await expect(foreign.adoptForeignInvoiceFile(actor, gueltig, datei(minimum), kleinunternehmerStand)).rejects.toThrow(/keine E-Rechnung/);
  }, 30_000);

  it("ANGRIFF: das XML-Original einer festgeschriebenen Rechnung lässt sich nicht austauschen", async () => {
    const contactId = await company("SKR03", "soll");
    const file = datei(xml);
    const { id } = await foreign.adoptForeignInvoiceFile(actor, await angaben(contactId, file), file, kleinunternehmerStand);
    const tausch = sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`update invoices set xml_file_sha256 = ${"0".repeat(64)} where id = ${id}`;
    });
    await expect(tausch).rejects.toThrow();
  }, 30_000);

  it("lädt bei XML ohne E-Rechnung nicht zur Eingabe von Hand ein, die beim Übernehmen scheitern muss", async () => {
    await expect(foreign.foreignInvoiceProposal(datei("<kontoauszug/>"))).rejects.toThrow(/keine E-Rechnung|nur als PDF oder E-Rechnung/);
  }, 30_000);

  it("hält eine XML nicht für ein PDF, nur weil sie mit einem Kommentar beginnt, der %PDF- nennt", async () => {
    const { looksLikePdf } = await import("./fremdsystem.ts");
    expect(looksLikePdf(new TextEncoder().encode("<!-- %PDF-1.7 --><rsm:CrossIndustryInvoice/>"))).toBe(false);
  });
});
