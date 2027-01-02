import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Kopf- und Fußtext der Folgebelege aus dem Standard ihrer Belegart, eigener Satz der Auftragsbestätigung (#4387) */
describe.skipIf(!testDatabaseUrl)("Texte der Folgebelege (Postgres)", () => {
  const actor = "folgetext-test";
  const heute = "2029-05-02";
  const line = { description: "Bausatz Alpha", quantity: 2000, unit: "Stk." as const, unitPrice: 2500, taxRate: 1900 as const };
  let sql: postgres.Sql;
  let contactId: string;
  let rechnungen: typeof import("./index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    const { CONTACT_DEFAULTS } = await import("../api/contacts-schemas.ts");
    await sql`insert into "user"(id, name, email, role) values (${actor}, 'Testkonto', 'konto@example.test', 'inhaber')`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Belegtest Alpha', 'Prüfweg 1', '00001', 'Testort', 'firma@example.test', '123/456/78901', 'DE136695976', 'BY',
              'DE36000000000000000000', 'TESTDE00XXX', 'Testbank')`;
    contactId = (await stammdaten.createContact(actor, { ...CONTACT_DEFAULTS, name: "Belegtest Beta", strasse: "Prüfweg 2", plz: "00002", ort: "Testort" })).id;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function angebot() {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2029-05-01",
      validUntil: "2029-05-31",
      serviceFrom: null,
      serviceTo: null,
      intro: "Gern biete ich an.",
      note: "Möchten Sie annehmen?",
      lines: [line],
    });
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    await sql`update quotes set decided_at = '2029-05-01T10:00:00+02:00'::timestamptz where id = ${quote.id}`;
    return quote;
  }

  async function bestaetigung(quoteId: string) {
    const input = rechnungen.orderConfirmationInputSchema.parse({ quoteId, issueDate: heute });
    const { confirmation } = await rechnungen.createOrderConfirmation(actor, input, heute, { id: crypto.randomUUID() });
    const [row] = await sql`select document from order_confirmations where id = ${confirmation.id}`;
    return { ...confirmation, document: row!.document as { intro?: string; note?: string; closingText?: string } };
  }

  const standard = (standardFuer: "rechnung" | "auftragsbestaetigung", kind: "kopf" | "fuss", text: string) =>
    stammdaten.createTextBlock(actor, stammdaten.textBlockInputSchema.parse({ name: `${standardFuer} ${kind}`, kind, text, standardFuer }));

  it("behält ohne Standard die Texte aus dem Angebot und nennt nur den Bezug", async () => {
    const quote = await angebot();
    const confirmation = await bestaetigung(quote.id);
    expect(confirmation.document).toMatchObject({ intro: "Gern biete ich an.", note: "Möchten Sie annehmen?" });
    expect(confirmation.document).not.toHaveProperty("closingText");
    const invoice = await rechnungen.quoteToInvoice(actor, quote.id, heute);
    expect(invoice).toMatchObject({ intro: "Gern biete ich an.", note: `Gemäß unserem Angebot ${quote.number} vom 01.05.2029.` });
  });

  it("nimmt die Standardtexte der Belegart, in der Rechnung mit dem Bezug davor", async () => {
    await standard("auftragsbestaetigung", "kopf", "Danke für den Auftrag.");
    await standard("auftragsbestaetigung", "fuss", "Gruß zur Bestätigung");
    await standard("rechnung", "kopf", "Ich berechne.");
    await standard("rechnung", "fuss", "Gruß zur Rechnung");
    await stammdaten.saveBelegtext(actor, { slug: "auftragsbestaetigung.schlusssatz", sprache: "de", text: "Ich bestätige {betrag}." }, null);

    const quote = await angebot();
    const confirmation = await bestaetigung(quote.id);
    expect(confirmation.document).toMatchObject({
      intro: "Danke für den Auftrag.",
      note: "Gruß zur Bestätigung",
      closingText: "Ich bestätige 59,50\u00a0€.",
    });

    const fromQuote = await rechnungen.quoteToInvoice(actor, (await angebot()).id, heute);
    expect(fromQuote.intro).toBe("Ich berechne.");
    expect(fromQuote.note).toMatch(/^Gemäß unserem Angebot .+ vom 01\.05\.2029\.\n\nGruß zur Rechnung$/);

    const fromConfirmation = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    expect(fromConfirmation).toMatchObject({
      intro: "Ich berechne.",
      note: `Gemäß unserer Auftragsbestätigung ${confirmation.number} vom 02.05.2029.\n\nGruß zur Rechnung`,
    });
  });

  it("lässt den Bezug weg, wenn er mit dem Fußtext nicht mehr in den Hinweis passt", async () => {
    const lang = "x".repeat(2000);
    await sql`update text_blocks set text = ${lang} where standard_fuer = 'rechnung' and kind = 'fuss'`;
    const invoice = await rechnungen.quoteToInvoice(actor, (await angebot()).id, heute);
    expect(invoice.note).toBe(lang);
  });
});
