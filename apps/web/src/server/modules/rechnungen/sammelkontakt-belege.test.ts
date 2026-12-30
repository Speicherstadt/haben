import { buildEInvoice } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { empfaengerAusXml } from "./sammelkontakt-empfaenger.ts";
import { sammelkontaktStand } from "./test-sammelkontakt-stand.ts";

/** Storno, Korrektur und Ersatzrechnung aus Haben am Sammelkontakt nennen den Empfänger (#4486) */
const erika = { name: "Erika Muster", strasse: "Gartenweg 5", plz: "80331", ort: "München", land: "DE", email: "erika.muster@example.com" };
const leistung = { description: "Poster", quantity: 1000, unit: "Stk." as const, unitPrice: 10_000, taxRate: 1900 as const };

describe.skipIf(!testDatabaseUrl)("Belege aus Haben am Sammelkontakt (Postgres)", () => {
  let foreign: typeof import("./fremdrechnung.ts");
  let invoices: typeof import("./index.ts");
  let mail: typeof import("./invoice-mail.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const today = "2026-10-20";

  beforeAll(async () => {
    sql = await setupTestDb();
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

  async function ersatz(contactId: string, originalId: string) {
    const [original] = await sql`select service_from, service_to from invoices where id = ${originalId}`;
    const entwurf = await invoices.createDraft(
      actor,
      invoices.draftSchema.parse({
        contactId,
        issueDate: today,
        ...(original!.service_from ? { serviceFrom: original!.service_from } : {}),
        ...(original!.service_to ? { serviceTo: original!.service_to } : {}),
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [leistung],
        replacesInvoiceId: originalId,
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
});
