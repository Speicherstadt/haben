import { buildEInvoice } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { empfaengerAusXml } from "./sammelkontakt-empfaenger.ts";

/** Empfänger hinter einem Sammelkontakt (#4484): Käuferstand, Buchungstexte, Listen, Suche und Bankabgleich */
const erika = {
  name: "Erika Muster",
  strasse: "Gartenweg 5",
  plz: "80331",
  ort: "München",
  land: "DE",
  email: "erika.muster@example.com",
};
const beleg = (buyer = erika) => sampleDocument({ number: "WS-2001", buyer });

describe("empfaengerAusXml", () => {
  it.each(["zugferd", "xrechnung-ubl"] as const)("liest Name, Anschrift und E-Mail (%s)", async (format) => {
    const { xml } = await buildEInvoice({ ...beleg(), format, buyer: { ...erika, leitwegId: "991-12345-67", adresszusatz: "2. Stock" } });
    expect(empfaengerAusXml(xml)).toMatchObject({ ...erika, adresszusatz: "2. Stock" });
  });

  it("findet in einer unlesbaren Datei keinen", () => {
    expect(empfaengerAusXml("<kein-beleg/>")).toBeUndefined();
    expect(empfaengerAusXml("kein XML")).toBeUndefined();
  });
});

describe.skipIf(!testDatabaseUrl)("Sammelkontakt mit Empfänger (Postgres)", () => {
  let foreign: typeof import("./fremdrechnung.ts");
  let invoices: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let storno: typeof import("./fremdstorno.ts");
  let korrektur: typeof import("./fremdkorrektur-uebernommen.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");
  let datev: typeof import("../auswertungen/datev-export.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let auswertungen: typeof import("../auswertungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const today = "2026-10-20";
  const pdf = new TextEncoder().encode("%PDF-1.7\n% Original aus dem Webshop\n");

  beforeAll(async () => {
    sql = await setupTestDb();
    foreign = await import("./fremdrechnung.ts");
    invoices = await import("./index.ts");
    bank = await import("../bank/index.ts");
    storno = await import("./fremdstorno.ts");
    korrektur = await import("./fremdkorrektur-uebernommen.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
    datev = await import("../auswertungen/datev-export.ts");
    contacts = await import("../stammdaten/contacts.ts");
    auswertungen = await import("../auswertungen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function setup(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", isSammelkontakt = true, name = "Webshop-Kunden") {
    await leeren(sql)`truncate write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 14, '[]'::jsonb)`;
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name,
      strasse: "Am Markt 1",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
      isSammelkontakt,
    });
    return id;
  }

  const input = (contactId: string, over: Record<string, unknown> = {}) => ({
    number: "WS-2001",
    issueDate: "2026-10-02",
    dueDate: "2026-10-16",
    contactId,
    taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
    ...over,
  });

  async function uebernehmen(contactId: string, over: Record<string, unknown> = {}) {
    const bytes = new TextEncoder().encode((await buildEInvoice({ ...beleg(), format: "xrechnung-cii", buyer: { ...erika, leitwegId: "991-12345-67" } })).xml);
    const datei = { bytes, filename: "WS-2001.xml", mimeType: "application/xml" };
    const proposal = await foreign.foreignInvoiceProposal(datei);
    return foreign.adoptForeignInvoiceFile(actor, { ...proposal, contactId, ...over }, datei, kleinunternehmerStand);
  }

  const zeile = async (id: string) => (await sql`select buyer from invoices where id = ${id}`)[0]!.buyer;
  const buchungstexte = async () => (await sql`select description from journal_entries order by created_at`).map((r) => r.description);

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`${kontenrahmen}, ${versteuerung}: versiegelt den Empfänger, bucht ihn mit und findet ihn beim Zahlungseingang`, async () => {
      const contactId = await setup(kontenrahmen, versteuerung);
      const { id } = await uebernehmen(contactId);

      expect(await zeile(id)).toMatchObject({ name: "Webshop-Kunden", strasse: "Am Markt 1", empfaenger: erika });
      expect(await buchungstexte()).toContain("Rechnung WS-2001 aus dem Fremdsystem · Webshop-Kunden (Erika Muster)");
      // Nur die eigene Rechnung: Zu den Zeilen, die ein früherer Test geleert hat, stehen Siegel und Audit-Log noch da
      expect((await auswertungen.checkIntegrity(today)).problems.filter((b) => b.zeile === id)).toEqual([]);

      expect(await sql`select count(*)::int as n from seals where row_id = ${id}`).not.toEqual([{ n: 0 }]);

      const [liste] = await invoices.listInvoices(today, id);
      expect(liste).toMatchObject({ customer: "Webshop-Kunden", customerLabel: "Webshop-Kunden (Erika Muster)" });
      const { invoices: treffer } = await invoices.searchRechnungen("Erika Muster", ["invoices"], { includeDrafts: true });
      expect(treffer!.hits.map((h) => [h.id, h.customer])).toEqual([[id, "Webshop-Kunden (Erika Muster)"]]);

      const [posten] = await bank.openItems();
      expect(posten).toMatchObject({ partyName: "Webshop-Kunden", empfaenger: "Erika Muster" });

      // Mahnung: Die Seite zeigt den Empfänger, bestätigt wird weiter der Kunde allein
      const entwurf = (await invoices.dunningDraft(id, today))!;
      expect(entwurf.invoice).toMatchObject({ customer: "Webshop-Kunden", customerLabel: "Webshop-Kunden (Erika Muster)" });

      // Bei Soll steht die Rechnung in den Quellen der Voranmeldung
      if (versteuerung === "soll") {
        const { revenue } = await umsatzsteuer.computeVatFigures({ year: 2026, month: 9 });
        expect(revenue.map((q) => q.customer)).toContain("Webshop-Kunden (Erika Muster)");
      }

      // Der DATEV-Export kürzt den Buchungstext wie bisher auf 60 Zeichen
      await sql`update company set datev_berater_nr = '1001', datev_mandant_nr = '1'`;
      const { bytes } = await datev.datevExport(2026, new Date("2026-11-05T10:00:00Z"));
      const text = "Rechnung WS-2001 aus dem Fremdsystem · Webshop-Kunden (Erika Muster)";
      expect(new TextDecoder("windows-1252").decode(bytes)).toContain(`"${text.slice(0, 60)}"`);

      // Storno in Haben: derselbe Käuferstand, also derselbe Empfänger
      await invoices.cancelInvoice(actor, id, today);
      // Das Storno bucht mehrere Zeilen mit demselben Zeitstempel; welche die letzte ist, steht nicht fest
      expect(await buchungstexte()).toContainEqual(expect.stringMatching(/^Storno.*· Webshop-Kunden \(Erika Muster\)$/));
    });
  }

  it("nimmt beim Storno aus dem Fremdsystem dessen Empfänger, sonst den des Originals", async () => {
    const contactId = await setup("SKR03", "ist");
    const { id } = await uebernehmen(contactId);
    const stornoDoc = sampleDocument({ kind: "storno", number: "WS-2002", buyer: { ...erika, name: "Max Muster" } });
    const { pdf: bytes } = await buildEInvoice({ ...stornoDoc, corrects: { number: "WS-2001", issueDate: "2026-10-02" } });
    const storniert = await storno.adoptForeignCancellationFile(
      actor,
      { invoiceId: id, number: "WS-2002", issueDate: "2026-10-02" },
      { bytes, filename: "WS-2002.pdf", mimeType: "application/pdf" },
    );
    expect((await zeile(storniert.id)).empfaenger).toMatchObject({ name: "Max Muster" });
    expect(await buchungstexte()).toContain("Storno WS-2002 aus dem Fremdsystem · Webshop-Kunden (Max Muster)");
  }, 30_000);

  it("nimmt beim PDF ohne E-Rechnung die Angabe aus Formular oder REST-API", async () => {
    const contactId = await setup("SKR03", "ist");
    const { id } = await foreign.adoptForeignInvoice(actor, input(contactId, { empfaenger: { name: "Erika Muster", ort: "" } }), pdf, kleinunternehmerStand);
    expect((await zeile(id)).empfaenger).toEqual({ name: "Erika Muster" });
  });

  it("belegt die Zahlung von Hand und die Barzahlung mit dem Empfänger vor", async () => {
    const contactId = await setup("SKR03", "ist");
    const { id } = await uebernehmen(contactId, { dueDate: "2026-10-16" });
    expect(await bank.vonHandVorlage({ kind: "invoice", invoiceId: id })).toMatchObject({ counterpartyName: "Erika Muster" });
    expect((await bank.cashInvoiceCandidates()).map((c) => c.customer)).toEqual(["Webshop-Kunden (Erika Muster)"]);
  });

  it("liest beim PDF den Empfänger aus den Angaben der REST-API in den Vorschlag", async () => {
    await setup("SKR03", "ist");
    const vorschlag = await foreign.foreignInvoiceProposal({ bytes: pdf, filename: "WS-2001.pdf", mimeType: "application/pdf" }, { buyerContact: erika });
    expect(vorschlag).toMatchObject({ from: null, buyerContact: erika });
  });

  it("nennt den Empfänger beim Storno aus dem Fremdsystem, auch wenn der Kontakt kein Sammelkontakt mehr ist", async () => {
    const contactId = await setup("SKR03", "ist");
    const { id } = await uebernehmen(contactId);
    await sql`update contacts set is_sammelkontakt = false where id = ${contactId}`;
    const stornoDoc = sampleDocument({ kind: "storno", number: "WS-2002", buyer: erika });
    const { pdf: bytes } = await buildEInvoice({ ...stornoDoc, corrects: { number: "WS-2001", issueDate: "2026-10-02" } });
    await storno.adoptForeignCancellationFile(
      actor,
      { invoiceId: id, number: "WS-2002", issueDate: "2026-10-02" },
      { bytes, filename: "WS-2002.pdf", mimeType: "application/pdf" },
    );
    expect(await buchungstexte()).toContain("Storno WS-2002 aus dem Fremdsystem · Webshop-Kunden (Erika Muster)");
  }, 30_000);

  it("nennt bei der Korrektur aus dem Fremdsystem deren Empfänger im Buchungstext", async () => {
    const contactId = await setup("SKR04", "soll");
    const { id } = await uebernehmen(contactId);
    const lines = [{ description: "Rückgabe", quantity: 1000, unit: "Psch.", unitPrice: 1_000, taxRate: 1900 as const }];
    const doc = sampleDocument({ kind: "korrektur", number: "WS-2003", lines, buyer: { ...erika, name: "Max Muster" } });
    const { pdf: bytes } = await buildEInvoice({
      ...doc,
      issueDate: "2026-10-09",
      dueDate: "2026-10-09",
      corrects: { number: "WS-2001", issueDate: "2026-10-02" },
    });
    await korrektur.adoptForeignCorrectionFile(
      actor,
      { invoiceId: id, number: "WS-2003", issueDate: "2026-10-09" },
      { bytes, filename: "WS-2003.pdf", mimeType: "application/pdf" },
    );
    expect(await buchungstexte()).toContain("Korrektur WS-2003 zu Rechnung WS-2001 aus dem Fremdsystem · Webshop-Kunden (Max Muster)");
  }, 30_000);

  it("nennt den Empfänger bei der Barzahlung im Buchungstext und in den Umsätzen bei Ist", async () => {
    const contactId = await setup("SKR03", "ist");
    const { id } = await uebernehmen(contactId);
    await bank.createCashInvoiceEntry(actor, { invoiceId: id, date: "2026-10-12", amount: 11_900 }, today);
    expect(await buchungstexte()).toContain("Rechnung WS-2001 · Webshop-Kunden (Erika Muster)");
    const { revenue } = await umsatzsteuer.computeVatFigures({ year: 2026, month: 10 });
    expect(revenue.map((q) => q.customer)).toContain("Webshop-Kunden (Erika Muster)");
  }, 30_000);

  it("findet den Empfänger auch bei der Auswahl auf dem Server (lange Liste, ZIP)", async () => {
    const contactId = await setup("SKR03", "ist");
    const { id } = await uebernehmen(contactId);
    expect((await invoices.rechnungstreffer({ suche: "Erika Muster" }, today)).map((r) => r.id)).toEqual([id]);
  }, 30_000);

  it("nennt den Empfänger in der Liste zur EU-Schwelle", async () => {
    const contactId = await setup("SKR03", "ist");
    await sql`update contacts set land = 'AT', ort = 'Wien', plz = '1010' where id = ${contactId}`;
    const { id } = await uebernehmen(contactId);
    const { rechnungen } = await invoices.euSchwellenStand(2026);
    expect(rechnungen.map((r) => [r.id, r.kunde])).toEqual([[id, "Webshop-Kunden (Erika Muster)"]]);
  });

  it("ändert ohne Sammelkontakt nichts, auch mit Empfänger in der Datei", async () => {
    const contactId = await setup("SKR03", "ist", false, "Erika Muster");
    const { id } = await uebernehmen(contactId, { empfaenger: { name: "Jemand anderes" } });
    expect(await zeile(id)).not.toHaveProperty("empfaenger");
    expect(await buchungstexte()).toEqual(["Rechnung WS-2001 aus dem Fremdsystem · Erika Muster"]);
  });

  it("zeigt bei gleichem Namen keine Klammer", async () => {
    const contactId = await setup("SKR03", "ist", true, "Erika Muster");
    const { id } = await uebernehmen(contactId);
    expect((await invoices.listInvoices(today, id))[0]!.customerLabel).toBe("Erika Muster");
    expect((await bank.openItems())[0]).not.toHaveProperty("empfaenger");
  });
});
