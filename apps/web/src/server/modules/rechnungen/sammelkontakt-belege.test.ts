import { buildEInvoice } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { empfaengerAusXml } from "./sammelkontakt-empfaenger.ts";
import { sammelkontaktStand } from "./test-sammelkontakt-stand.ts";

/** Storno, Korrektur und Ersatzrechnung aus Haben am Sammelkontakt nennen den Empfänger (#4486) */
const erika = { name: "Erika Muster", strasse: "Gartenweg 5", plz: "80331", ort: "München", land: "DE", email: "erika.muster@example.com" };
/** Was Entwurfs-PDF und Mail an Text bekommen */
const gesetzt = vi.hoisted(() => ({ entwurf: [] as { name: string }[], mails: [] as { cc?: string }[] }));
vi.mock("@haben/dokumente", async (original) => {
  const echt = await original<typeof import("@haben/dokumente")>();
  return {
    ...echt,
    renderInvoiceDraftPdf: (doc: Parameters<typeof echt.renderInvoiceDraftPdf>[0]) => {
      gesetzt.entwurf.push(doc.buyer);
      return echt.renderInvoiceDraftPdf(doc);
    },
  };
});
vi.mock("../mail/index.ts", async (original) => ({
  ...(await original<typeof import("../mail/index.ts")>()),
  send: async (_actor: string, mail: { cc?: string }) => void gesetzt.mails.push(mail),
}));
const leistung = { description: "Poster", quantity: 1000, unit: "Stk." as const, unitPrice: 10_000, taxRate: 1900 as const };

describe.skipIf(!testDatabaseUrl)("Belege aus Haben am Sammelkontakt (Postgres)", () => {
  let foreign: typeof import("./fremdrechnung.ts");
  let invoices: typeof import("./index.ts");
  let mail: typeof import("./invoice-mail.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const today = "2026-10-20";

  beforeAll(async () => {
    sql = await setupTestDb({ echtePdf: true });
    foreign = await import("./fremdrechnung.ts");
    invoices = await import("./index.ts");
    mail = await import("./invoice-mail.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Eine übernommene E-Rechnung an Erika Muster auf dem Sammelkontakt */
  async function uebernommen(contactId: string) {
    const doc = { ...sampleDocument({ number: "WS-2001", lines: [leistung], buyer: erika }), issueDate: "2026-10-02", dueDate: "2026-10-16" };
    const bytes = new TextEncoder().encode((await buildEInvoice({ ...doc, format: "xrechnung-cii", buyer: { ...erika, leitwegId: "991-12345-67" } })).xml);
    const datei = { bytes, filename: "WS-2001.xml", mimeType: "application/xml" };
    const proposal = await foreign.foreignInvoiceProposal(datei);
    return (await foreign.adoptForeignInvoiceFile(actor, { ...proposal, contactId }, datei, kleinunternehmerStand)).id;
  }

  const zeile = async (id: string) => (await sql`select buyer, xml, kind from invoices where id = ${id}`)[0]!;
  const buchungstexte = async () => (await sql`select description from journal_entries`).map((r) => r.description);

  async function ersatz(contactId: string, originalId: string, extra: { contactPersonId?: string; lines?: (typeof leistung)[] } = {}) {
    const [original] = await sql`select service_from, service_to from invoices where id = ${originalId}`;
    const entwurf = await invoices.createDraft(
      actor,
      invoices.draftSchema.parse({
        contactId,
        issueDate: today,
        serviceFrom: original!.service_from ?? today,
        serviceTo: original!.service_to ?? today,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [leistung],
        replacesInvoiceId: originalId,
        ...extra,
      }),
    );
    return entwurf.id;
  }

  const festschreiben = (id: string) => invoices.finalizeInvoice(actor, id, kleinunternehmerStand);

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    describe(`${kontenrahmen}, ${versteuerung}`, () => {
      const setup = () => sammelkontaktStand(sql, actor, { kontenrahmen, versteuerung, email: "shop@example.com" });

      it("Storno: Empfänger in E-Rechnung und E-Mail, Buchung und Käuferstand bleiben beim Sammelkontakt", async () => {
        const id = await uebernommen(await setup());
        const vorher = await zeile(id);
        const storno = await invoices.cancelInvoice(actor, id, today);
        const gespeichert = await zeile(storno.id);
        expect(empfaengerAusXml(gespeichert.xml)).toEqual(erika);
        expect(gespeichert.buyer).toMatchObject({ name: "Webshop-Kunden", strasse: "Am Markt 1", empfaenger: erika });
        expect(await buchungstexte()).toContainEqual(expect.stringMatching(/^Storno.*· Webshop-Kunden \(Erika Muster\)$/));
        expect(await zeile(id)).toEqual(vorher);
        const entwurf = await mail.invoiceMailDraft(storno.id);
        expect(entwurf).toMatchObject({ to: erika.email, empfaengerQuelle: "vom Beleg" });
        expect(entwurf.body).not.toContain("Webshop");
      }, 60_000);

      it("Korrektur: Empfänger in der E-Rechnung", async () => {
        const id = await uebernommen(await setup());
        const entwurf = await invoices.createCorrection(actor, id, today);
        // Eine Korrektur über den ganzen Betrag wäre ein Storno: nur die Hälfte mindern
        await sql`update invoice_lines set unit_price = -5000, net = -5000 where invoice_id = ${entwurf.id}`;
        await sql`update invoices set net = -5000, tax = -950, gross = -5950 where id = ${entwurf.id}`;
        await sql`update invoice_taxes set base = -5000, tax = -950 where invoice_id = ${entwurf.id}`;
        const korrektur = await festschreiben(entwurf.id);
        expect(empfaengerAusXml((await zeile(korrektur.id)).xml)).toEqual(erika);
      }, 60_000);

      it("Ersatzrechnung: Empfänger in E-Rechnung und Käuferstand, auch deren Storno", async () => {
        const contactId = await setup();
        const id = await uebernommen(contactId);
        await invoices.cancelInvoice(actor, id, today);
        const neu = await festschreiben(await ersatz(contactId, id));
        const gespeichert = await zeile(neu.id);
        expect(empfaengerAusXml(gespeichert.xml)).toEqual(erika);
        expect(gespeichert.buyer).toMatchObject({ name: "Webshop-Kunden", empfaenger: erika });
        const storno = await invoices.cancelInvoice(actor, neu.id, today);
        expect(empfaengerAusXml((await zeile(storno.id)).xml)).toEqual(erika);
      }, 60_000);
    });
  }

  it("liest bei früher übernommenen Rechnungen den Empfänger aus der gespeicherten E-Rechnung", async () => {
    const contactId = await sammelkontaktStand(sql, actor, { kontenrahmen: "SKR03", versteuerung: "ist", isSammelkontakt: false, email: "shop@example.com" });
    const id = await uebernommen(contactId);
    expect((await zeile(id)).buyer).not.toHaveProperty("empfaenger");
    await sql`update contacts set is_sammelkontakt = true where id = ${contactId}`;
    const vorher = await zeile(id);
    const storno = await invoices.cancelInvoice(actor, id, today);
    expect(empfaengerAusXml((await zeile(storno.id)).xml)).toEqual(erika);
    expect(await zeile(id)).toEqual(vorher);
  }, 60_000);

  it("ohne Empfänger: Hinweis, Storno bleibt möglich und nennt den Sammelkontakt", async () => {
    const contactId = await sammelkontaktStand(sql, actor, { kontenrahmen: "SKR03", versteuerung: "ist", email: "shop@example.com" });
    const { id } = await foreign.adoptForeignInvoice(
      actor,
      {
        number: "WS-2001",
        issueDate: "2026-10-02",
        dueDate: "2026-10-16",
        contactId,
        taxes: [{ rate: 1900, net: 100_000, tax: 19_000 }],
        empfaenger: { name: "Erika Muster" },
      },
      new TextEncoder().encode("%PDF-1.7\n% Original aus dem Webshop\n"),
      kleinunternehmerStand,
    );
    expect(await invoices.empfaengerFehlt((await invoices.getInvoice(id))!.invoice)).toBe(true);
    const storno = await invoices.cancelInvoice(actor, id, today);
    expect(empfaengerAusXml((await zeile(storno.id)).xml)).toMatchObject({ name: "Webshop-Kunden", strasse: "Am Markt 1" });
    expect((await mail.invoiceMailDraft(storno.id)).to).toBe("shop@example.com");
  }, 60_000);

  it("mit brauchbarem Empfänger kein Hinweis, bei einer normalen Rechnung am Sammelkontakt auch nicht", async () => {
    const contactId = await sammelkontaktStand(sql, actor, { kontenrahmen: "SKR03", versteuerung: "ist", email: "shop@example.com" });
    const id = await uebernommen(contactId);
    expect(await invoices.empfaengerFehlt((await invoices.getInvoice(id))!.invoice)).toBe(false);
    const entwurf = await invoices.createDraft(
      actor,
      invoices.draftSchema.parse({
        contactId,
        issueDate: today,
        serviceFrom: today,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        serviceTo: today,
        lines: [leistung],
      }),
    );
    expect(await invoices.empfaengerFehlt(entwurf)).toBe(false);
    // Eine Rechnung aus Haben an den Sammelkontakt meint ihn selbst
    const eigene = await invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
    expect(await invoices.empfaengerFehlt(eigene)).toBe(false);
  }, 60_000);

  /** Die Positionen zu den Beträgen von `ausPdf` */
  const wiePdf = { lines: [{ ...leistung, unitPrice: 100_000 }] };

  /** Eine PDF-Übernahme an Erika Muster, von der nur `empfaenger` bekannt ist */
  async function ausPdf(contactId: string, empfaenger?: Record<string, string>) {
    const angaben = {
      number: "WS-2001",
      issueDate: "2026-10-02",
      dueDate: "2026-10-16",
      serviceFrom: "2026-10-02",
      serviceTo: "2026-10-02",
      contactId,
      ...(empfaenger ? { empfaenger: empfaenger as { name: string } } : {}),
    };
    const pdf = new TextEncoder().encode("%PDF-1.7\n% Original aus dem Webshop\n");
    return (await foreign.adoptForeignInvoice(actor, { ...angaben, taxes: [{ rate: 1900, net: 100_000, tax: 19_000 }] }, pdf, kleinunternehmerStand)).id;
  }

  const sammelkontakt = () => sammelkontaktStand(sql, actor, { kontenrahmen: "SKR03", versteuerung: "ist", email: "shop@example.com" });
  const fehlt = async (id: string) => invoices.empfaengerFehlt((await invoices.getInvoice(id))!.invoice);

  it("weist auch beim Storno einer Ersatzrechnung ohne Empfänger hin", async () => {
    const contactId = await sammelkontakt();
    const id = await ausPdf(contactId);
    await invoices.cancelInvoice(actor, id, today);
    const entwurf = await ersatz(contactId, id, wiePdf);
    expect(await fehlt(entwurf)).toBe(true);
    expect(await fehlt((await festschreiben(entwurf)).id)).toBe(true);
  }, 60_000);

  it("prüft vor dem Festschreiben die Adresse, an die die Mail geht", async () => {
    const external = await import("./external-finalize.ts");
    const mailModul = await import("../mail/index.ts");
    await mailModul.saveMailSettings(actor, {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "rechnung@testfirma.example",
      reminderTo: "max@testfirma.example",
      remindersEnabled: false,
      reminderDays: [],
    });
    const contactId = await sammelkontakt();
    const id = await ausPdf(contactId, erika);
    await sql`update contacts set email = '' where id = ${contactId}`;
    await invoices.cancelInvoice(actor, id, today);
    const entwurf = (await invoices.getInvoice(await ersatz(contactId, id, wiePdf)))!.invoice;
    expect(await external.mailProblem(entwurf)).toBeNull();
    await sql`update contacts set email = 'shop@example.com' where id = ${contactId}`;
    const ohne = await ausPdfOhneAdresse(contactId);
    expect(await external.mailProblem(ohne)).toBe("Der Kunde hat keine E-Mail-Adresse.");
  }, 60_000);

  async function ausPdfOhneAdresse(contactId: string) {
    const { email: _email, ...ohneEmail } = erika;
    const pdf = new TextEncoder().encode("%PDF-1.7\n% Zweites Original\n");
    const angaben = {
      number: "WS-2002",
      issueDate: "2026-10-02",
      dueDate: "2026-10-16",
      serviceFrom: "2026-10-02",
      serviceTo: "2026-10-02",
      contactId,
      empfaenger: ohneEmail,
    };
    const { id } = await foreign.adoptForeignInvoice(actor, { ...angaben, taxes: [{ rate: 1900, net: 100_000, tax: 19_000 }] }, pdf, kleinunternehmerStand);
    await invoices.cancelInvoice(actor, id, today);
    return (await invoices.getInvoice(await ersatz(contactId, id, wiePdf)))!.invoice;
  }

  it("lässt das Storno auch bei einem Namen mit Zeichen ohne Glyphe zu", async () => {
    const contactId = await sammelkontakt();
    const id = await ausPdf(contactId, { ...erika, name: "Erika \uFFFF" });
    const storno = await invoices.cancelInvoice(actor, id, today);
    expect(empfaengerAusXml((await zeile(storno.id)).xml)).toMatchObject({ name: "Webshop-Kunden" });
  }, 60_000);

  it("schickt nicht an eine Liste von Adressen aus dem Empfängerfeld", async () => {
    const contactId = await sammelkontakt();
    const id = await ausPdf(contactId, { ...erika, email: "erika.muster@example.com, opfer@example.net" });
    const storno = await invoices.cancelInvoice(actor, id, today);
    expect((await mail.invoiceMailDraft(storno.id)).to).toBe("");
  }, 60_000);

  it("bietet beim Beleg an den Empfänger keine Kopie an den Ansprechpartner des Sammelkontakts an", async () => {
    const contactId = await sammelkontakt();
    const personen = await import("../stammdaten/index.ts");
    const person = personen.contactPersonInputSchema.parse({ name: "Shop Team", email: "team@example.com" });
    const contactPersonId = await personen.createContactPerson(actor, contactId, person);
    const id = await ausPdf(contactId, erika);
    await invoices.cancelInvoice(actor, id, today);
    const neu = await festschreiben(await ersatz(contactId, id, { ...wiePdf, contactPersonId }));
    expect((await mail.invoiceMailDraft(neu.id)).ansprechpartnerEmail).toBe("");
  }, 60_000);

  it("nimmt einen Beleg ohne Empfänger aus der Sammelfreigabe", async () => {
    const contactId = await sammelkontakt();
    const id = await ausPdf(contactId);
    await invoices.cancelInvoice(actor, id, today);
    const entwurf = await ersatz(contactId, id, wiePdf);
    await sql`update invoices set external_source = 'shop', external_id = '4486' where id = ${entwurf}`;
    const [ergebnis] = await invoices.pruefeFreigabe([entwurf], { quelle: "shop", datum: today }, kleinunternehmerStand);
    expect(ergebnis!.grund).toMatch(/Sammelkontakt statt des Empfängers/);
  }, 60_000);

  async function zugang(templates: Record<string, { subject: string; body: string }> = {}) {
    await (await import("../mail/mail.ts")).saveMailSettings(actor, {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "rechnung@testfirma.example",
      reminderTo: "max@testfirma.example",
      remindersEnabled: false,
      reminderDays: [],
      templates,
    });
  }

  /** Ersatzrechnung an Erika Muster, als Entwurf */
  async function ersatzAnErika(extra: { contactPersonId?: (contactId: string) => Promise<string> } = {}) {
    const contactId = await sammelkontakt();
    const id = await ausPdf(contactId, erika);
    await invoices.cancelInvoice(actor, id, today);
    const person = await extra.contactPersonId?.(contactId);
    return { contactId, entwurf: await ersatz(contactId, id, { ...wiePdf, ...(person ? { contactPersonId: person } : {}) }) };
  }

  it("Ratenzahlung zur Ersatzrechnung: die Mail nennt und erreicht die Empfängerin der Rechnung", async () => {
    const { entwurf } = await ersatzAnErika();
    const { id } = await festschreiben(entwurf);
    await zugang({ "ratenzahlung:de": { subject: "Raten für {kunde}", body: "Hallo {kunde}," } });
    const installments = ["2026-12-01", "2027-01-04"].map((dueDate) => ({ dueDate, amount: 59_500 }));
    const plan = await invoices.ratenzahlungVereinbaren(actor, { invoiceId: id, installments }, "2026-11-10");
    const vorschlag = await invoices.ratenzahlungMailDraft(plan.id);
    expect(vorschlag).toMatchObject({ to: erika.email, subject: "Raten für Erika Muster" });
    gesetzt.mails.length = 0;
    await invoices.sendRatenzahlungMail(actor, plan.id, vorschlag);
    expect(gesetzt.mails).toMatchObject([{ to: erika.email, subject: "Raten für Erika Muster" }]);
  }, 60_000);

  it("Vorschau und Entwurfs-PDF der Ersatzrechnung nennen den Empfänger", async () => {
    const { contactId, entwurf } = await ersatzAnErika();
    const preview = await import("./document-preview.ts");
    const blatt = await preview.documentPreview(
      preview.documentPreviewSchema.parse({
        kind: "rechnung",
        draftId: entwurf,
        number: "ENTWURF",
        issueDate: today,
        dueDate: today,
        validUntil: null,
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 0,
        contactId,
        contactPersonId: null,
        buyerOrderReference: "",
        sellerOrderReference: "",
        despatchAdviceReference: "",
        lines: [{ description: "Poster", quantity: 1000, unit: "Stk.", unitPrice: 100_000, taxRate: 1900 }],
        plan: [],
        intro: "",
        note: "",
        taxTreatment: "regulaer",
        exemptionReason: "",
        priceMode: "netto",
        language: "de",
        variant: null,
        corrects: null,
        currency: "EUR",
        skonto: [],
        sepaMandateId: null,
        design: {},
      }),
    );
    expect(blatt.text.flatMap((teil) => teil.lines).join("\n")).toContain("Gartenweg 5");
    gesetzt.entwurf.length = 0;
    await (await import("./draft-pdf.ts")).invoiceDraftPdf(entwurf);
    expect(gesetzt.entwurf.at(-1)?.name).toBe("Erika Muster");
  }, 60_000);

  it("schickt beim Beleg an den Empfänger auch beim Versand keine Kopie an den Ansprechpartner des Sammelkontakts", async () => {
    const { entwurf } = await ersatzAnErika({
      contactPersonId: async (contactId) => {
        const stamm = await import("../stammdaten/index.ts");
        return stamm.createContactPerson(actor, contactId, stamm.contactPersonInputSchema.parse({ name: "Shop Team", email: "team@example.com" }));
      },
    });
    const neu = await festschreiben(entwurf);
    await zugang();
    gesetzt.mails.length = 0;
    await mail.deliverInvoiceMail(actor, neu.id, { to: erika.email, subject: "Rechnung", body: "Anbei.", attachmentIds: [], ansprechpartnerCopy: true });
    expect(gesetzt.mails).toHaveLength(1);
    expect(gesetzt.mails[0]!.cc).toBeUndefined();
  }, 60_000);

  it("Mahnung zur Ersatzrechnung: die Mail nennt und erreicht die Empfängerin der Rechnung", async () => {
    const { entwurf } = await ersatzAnErika();
    const { id } = await festschreiben(entwurf);
    await zugang({ "mahnung-1:de": { subject: "Mahnung für {kunde}", body: "Hallo {kunde}," } });
    const mahnung = await invoices.createDunning(
      actor,
      { invoiceId: id, level: 1, dueDate: "2027-12-01", fee: 0, flatFee: false, interest: null, intro: "Bitte zahlen.", closing: "" },
      "2026-11-10",
    );
    const vorschlag = await mail.dunningMailDraft(mahnung.id);
    expect(vorschlag).toMatchObject({ to: erika.email, subject: "Mahnung für Erika Muster" });
    gesetzt.mails.length = 0;
    await mail.sendDunningMail(actor, mahnung.id, vorschlag, "2026-11-10");
    expect(gesetzt.mails).toMatchObject([{ to: erika.email, subject: "Mahnung für Erika Muster" }]);
  }, 60_000);
});
