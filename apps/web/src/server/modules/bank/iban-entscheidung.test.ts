import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

const ACCOUNT_IBAN = "DE89370400440532013000";
/** IBAN in der E-Rechnung (BT-84 in cii-prefixes.xml) */
const RECHNUNG_IBAN = "DE02120300000000202051";
const KONTAKT_IBAN = "DE75512108001245126199";

/** Kontoauszug im CSV-Format der DKB, wie in bank.test.ts */
function dkbCsv(rows: string[][]) {
  const header = `"Girokonto";"${ACCOUNT_IBAN}"\n""\n"Kontostand vom 30.09.2026:";"1.000,00 €"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const body = rows.map((r) => r.map((c) => `"${c}"`).join(";")).join("\n");
  return new TextEncoder().encode(`\ufeff${header}${columns}${body}\n`);
}
const outgoing = (date: string, to: string, iban: string, purpose: string, amount: string) => [
  date,
  date,
  "Gebucht",
  "Müller & Söhne Design",
  to,
  purpose,
  "Ausgang",
  iban,
  amount,
  "",
  "",
  "",
];

const einvoice = () => new TextEncoder().encode(readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8"));

describe.skipIf(!testDatabaseUrl)("Abweichende IBAN der E-Rechnung am Beleg (Postgres, #410)", () => {
  let bank: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let documents: typeof import("../belege/documents.ts");
  let setKontaktBankverbindungen: typeof import("../stammdaten/index.ts").setKontaktBankverbindungen;
  let sql: postgres.Sql;
  const actor = "test-user";
  const now = new Date("2026-09-16T08:00:00Z");

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    documents = await import("../belege/documents.ts");
    ({ setKontaktBankverbindungen } = await import("../stammdaten/index.ts"));
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_iban_decisions, sepa_transfer_items, sepa_transfers, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, document_amounts, documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, versteuerung, kontenrahmen)
      values (1, 'Müller & Söhne Design', 'Musterstraße 1', '93047', 'Regensburg', 'a@example.com', '198/113/10010', 'BY',
              ${ACCOUNT_IBAN}, 'COBADEFFXXX', 'ist', 'SKR03')`;
  });

  const contactInput = (iban: string) => ({
    kundennummer: "",
    name: "Netzwerk Hosting GmbH",
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    ustId: "",
    iban,
    leitwegId: "",
    defaultFormat: null,
    isCustomer: false,
    isSupplier: true,
  });

  /** E-Rechnung mit IBAN DE0212…, gebucht, mit dem Kontakt als Lieferant */
  async function bookedEInvoice(contactId: string | null, bytes = einvoice()) {
    const { id } = await documents.uploadDocument(actor, { bytes, filename: "RE-2026-0815.xml" });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Netzwerk Hosting GmbH",
        supplierUstId: "DE987654328",
        supplierContactId: contactId,
        invoiceNumber: "RE-2026/0815",
        documentDate: "2026-09-15",
        dueDate: "2026-09-29",
        category: "software",
        payment: "bank",
        note: "",
        amounts: [
          { taxRate: 1900, net: 15_432, tax: 2_932 },
          { taxRate: 700, net: 2_990, tax: 209 },
        ],
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  const candidate = async (id: string) => (await bank.transferCandidates()).find((c) => c.documentId === id)!;
  const account = () => bank.createAccount(actor, { name: "Geschäftskonto", iban: ACCOUNT_IBAN });
  const transfer = async (documentId: string) => {
    const { id: bankAccountId } = await account();
    return bank.createSepaTransfer(actor, { bankAccountId, executionDate: "2026-09-17", items: [{ documentId, skonto: false }] }, now);
  };

  it("abweichend und nicht entschieden: Belegseite zeigt beide IBANs, unter Überweisungen gesperrt, auch serverseitig", async () => {
    const contact = await contacts.createContact(actor, contactInput("DE75 5121 0800 1245 1261 99"));
    const id = await bookedEInvoice(contact.id);

    expect(await bank.documentIbanCheck(id)).toEqual({ art: "abweichend", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN, entscheidung: null });
    const c = await candidate(id);
    expect(c.iban).toBeNull();
    expect(c.ibanDecisionNeeded).toBe(true);
    expect(c.problem).toBe("Die E-Rechnung nennt eine andere IBAN als der Kontakt: am Beleg entscheiden, welche gilt");
    await expect(transfer(id)).rejects.toThrow("am Beleg entscheiden");
    expect(await sql`select 1 from sepa_transfers`).toHaveLength(0);
  });

  it("IBAN der E-Rechnung nur für diesen Beleg: nach dem Buchen möglich, im Audit-Log, Kontakt und Sperre unverändert; die Datei geht an sie", async () => {
    const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
    const id = await bookedEInvoice(contact.id);
    const [before] = await sql`select locked_at, status from documents where id = ${id}`;

    await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });

    const check = await bank.documentIbanCheck(id);
    expect(check).toMatchObject({ art: "abweichend", entscheidung: { wahl: "e-rechnung", von: actor } });
    const [audit] = await sql`select count(*)::int as n from audit_log where table_name = 'document_iban_decisions' and action = 'INSERT'`;
    expect(audit!.n).toBe(1);
    const [after] = await sql`select locked_at, status from documents where id = ${id}`;
    expect(after).toEqual(before);
    const [kontakt] = await sql`select iban from contacts where id = ${contact.id}`;
    expect(kontakt!.iban).toBe(KONTAKT_IBAN);

    expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, ibanSource: "e-rechnung", problem: null, ibanDecisionNeeded: false });
    const { id: transferId } = await transfer(id);
    const file = await bank.sepaTransferFile(transferId);
    expect(file?.xml).toContain(`<IBAN>${RECHNUNG_IBAN}</IBAN>`);
    expect(file?.xml).not.toContain(`<IBAN>${KONTAKT_IBAN}</IBAN>`);
  });

  it("IBAN des Kontakts behalten: die Datei geht an den Kontakt; eine spätere Entscheidung ersetzt die frühere", async () => {
    const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
    const id = await bookedEInvoice(contact.id);
    await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
    await bank.decideDocumentIban(actor, id, { wahl: "kontakt", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
    expect(await candidate(id)).toMatchObject({ iban: KONTAKT_IBAN, ibanSource: "kontakt", problem: null });
    const { id: transferId } = await transfer(id);
    expect((await bank.sepaTransferFile(transferId))?.xml).toContain(`<IBAN>${KONTAKT_IBAN}</IBAN>`);
    // Beide Entscheidungen bleiben stehen: nur anhängbar
    expect(await sql`select wahl from document_iban_decisions order by created_at`).toHaveLength(2);
  });

  it("die Tabelle ist nur anhängbar", async () => {
    const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
    const id = await bookedEInvoice(contact.id);
    await bank.decideDocumentIban(actor, id, { wahl: "kontakt", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
    await expect(sql`update document_iban_decisions set wahl = 'e-rechnung'`).rejects.toThrow();
    await expect(sql`delete from document_iban_decisions`).rejects.toThrow();
  });

  it("geänderte IBAN im Kontakt verlangt eine neue Entscheidung", async () => {
    const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
    const id = await bookedEInvoice(contact.id);
    await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
    await contacts.updateContact(actor, contact.id, contactInput("DE44500105175407324931"));
    expect(await bank.documentIbanCheck(id)).toMatchObject({ art: "abweichend", kontaktIban: "DE44500105175407324931", entscheidung: null });
    expect(await candidate(id)).toMatchObject({ iban: null, ibanDecisionNeeded: true });
  });

  it("eine Entscheidung zu veralteten IBANs oder ohne Abweichung lehnt Haben ab", async () => {
    const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
    const id = await bookedEInvoice(contact.id);
    await expect(
      bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: "DE44500105175407324931", rechnungsIban: RECHNUNG_IBAN }),
    ).rejects.toThrow("Die IBANs haben sich geändert");
    await contacts.updateContact(actor, contact.id, contactInput(RECHNUNG_IBAN));
    await expect(bank.decideDocumentIban(actor, id, { wahl: "kontakt", kontaktIban: RECHNUNG_IBAN, rechnungsIban: RECHNUNG_IBAN })).rejects.toThrow(
      "Die IBANs haben sich geändert",
    );
    expect(await sql`select 1 from document_iban_decisions`).toHaveLength(0);
  });

  it("gleiche IBAN, anders geschrieben: kein Hinweis, keine Sperre", async () => {
    const contact = await contacts.createContact(actor, contactInput("de02 1203 0000 0000 2020 51"));
    const id = await bookedEInvoice(contact.id);
    expect(await bank.documentIbanCheck(id)).toEqual({ art: "gleich", rechnungsIban: RECHNUNG_IBAN });
    expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, ibanSource: "kontakt", problem: null, warning: null });
  });

  it("Kontakt ohne IBAN: IBAN der E-Rechnung erst nach Bestätigung, bis dahin gesperrt, auch serverseitig; der Kontakt bleibt unverändert", async () => {
    const contact = await contacts.createContact(actor, contactInput(""));
    const id = await bookedEInvoice(contact.id);
    expect(await bank.documentIbanCheck(id)).toEqual({ art: "ungeprueft", rechnungsIban: RECHNUNG_IBAN, entscheidung: null });
    expect(await candidate(id)).toMatchObject({
      iban: null,
      ibanDecisionNeeded: true,
      problem: "Die IBAN aus der E-Rechnung ist noch nicht bestätigt: am Beleg übernehmen",
    });
    const { id: bankAccountId } = await account();
    const file = () => bank.createSepaTransfer(actor, { bankAccountId, executionDate: "2026-09-17", items: [{ documentId: id, skonto: false }] }, now);
    await expect(file()).rejects.toThrow("noch nicht bestätigt");

    await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: null, rechnungsIban: RECHNUNG_IBAN });
    expect(await bank.documentIbanCheck(id)).toMatchObject({ art: "ungeprueft", entscheidung: { wahl: "e-rechnung", kontaktIban: null, von: actor } });
    expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, ibanSource: "e-rechnung", problem: null, ibanDecisionNeeded: false });
    const [kontakt] = await sql`select iban from contacts where id = ${contact.id}`;
    expect(kontakt!.iban).toBe("");
    const [audit] =
      await sql`select count(*)::int as n from audit_log where table_name = 'document_iban_decisions' and action = 'INSERT' and new_value ->> 'document_id' = ${id}`;
    expect(audit!.n).toBe(1);
    const { id: transferId } = await file();
    expect((await bank.sepaTransferFile(transferId))?.xml).toContain(`<IBAN>${RECHNUNG_IBAN}</IBAN>`);
  });

  describe("Im Kontakt speichern (#915)", () => {
    const alsWeitere = { iban: RECHNUNG_IBAN, bezeichnung: "Neue Bank" };
    const kontaktBank = async (id: string) => (await sql`select iban, bankverbindungen from contacts where id = ${id}`)[0];

    it("neu: Die IBAN wird die bevorzugte des Kontakts, der Beleg ist ohne Entscheidung nicht mehr gesperrt", async () => {
      const contact = await contacts.createContact(actor, contactInput(""));
      const id = await bookedEInvoice(contact.id);
      await bank.saveDocumentIban(actor, id, contact.id, alsWeitere);
      expect(await kontaktBank(contact.id)).toMatchObject({ iban: RECHNUNG_IBAN, bankverbindungen: [{ iban: RECHNUNG_IBAN, bevorzugt: true, aktiv: true }] });
      // Der Kontakt hat eine neue Version; der Beleg vergleicht jetzt gleiche IBANs
      expect((await sql`select 1 from contact_versions where contact_id = ${contact.id}`).length).toBeGreaterThan(1);
      expect(await bank.documentIbanCheck(id)).toEqual({ art: "gleich", rechnungsIban: RECHNUNG_IBAN });
      expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, ibanSource: "kontakt", problem: null, warning: null });
      expect(await sql`select 1 from document_iban_decisions`).toHaveLength(0);
    });

    it("abweichend, als weitere: Der Beleg geht an die IBAN der E-Rechnung, die bevorzugte bleibt", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const id = await bookedEInvoice(contact.id);
      await bank.saveDocumentIban(actor, id, contact.id, alsWeitere);
      expect(await kontaktBank(contact.id)).toMatchObject({
        iban: KONTAKT_IBAN,
        bankverbindungen: [
          { iban: KONTAKT_IBAN, bevorzugt: true },
          { iban: RECHNUNG_IBAN, bezeichnung: "Neue Bank", bevorzugt: false },
        ],
      });
      expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, problem: null, ibanDecisionNeeded: false });
      const { id: transferId } = await transfer(id);
      expect((await bank.sepaTransferFile(transferId))?.xml).toContain(`<IBAN>${RECHNUNG_IBAN}</IBAN>`);
    });

    it("abweichend, als bevorzugte: Sie steht danach in iban, die bisherige bleibt als weitere bekannt", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const id = await bookedEInvoice(contact.id);
      await bank.saveDocumentIban(actor, id, contact.id, { ...alsWeitere, bevorzugt: true });
      expect(await kontaktBank(contact.id)).toMatchObject({
        iban: RECHNUNG_IBAN,
        bankverbindungen: [
          { iban: KONTAKT_IBAN, bevorzugt: false, aktiv: true },
          { iban: RECHNUNG_IBAN, bevorzugt: true },
        ],
      });
    });

    it("nur die IBAN, die auf der E-Rechnung steht, und nur solange der Kontakt sie nicht kennt", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const id = await bookedEInvoice(contact.id);
      await expect(bank.saveDocumentIban(actor, id, contact.id, { iban: "DE44500105175407324931" })).rejects.toThrow("Die IBANs haben sich geändert");
      await contacts.updateContact(actor, contact.id, contactInput(RECHNUNG_IBAN));
      await expect(bank.saveDocumentIban(actor, id, contact.id, alsWeitere)).rejects.toThrow("Die IBANs haben sich geändert");
      expect(await kontaktBank(contact.id)).toMatchObject({ iban: RECHNUNG_IBAN, bankverbindungen: [{ iban: RECHNUNG_IBAN }] });
    });

    it("nicht in einen anderen Kontakt, wenn der Lieferant am Beleg inzwischen gewechselt hat", async () => {
      const gesehen = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const neu = await contacts.createContact(actor, { ...contactInput(""), name: "Ganz Andere GmbH" });
      const { id } = await documents.uploadDocument(actor, { bytes: einvoice(), filename: "RE-2026-0815.xml" });
      await sql`update documents set supplier_contact_id = ${neu.id} where id = ${id}`;
      await expect(bank.saveDocumentIban(actor, id, gesehen.id, alsWeitere)).rejects.toThrow("Der Lieferant am Beleg hat sich geändert");
      expect(await kontaktBank(neu.id)).toMatchObject({ iban: "", bankverbindungen: [] });
      await documents.deleteDocument(actor, id);
    });

    it("danach deaktiviert, geht nichts mehr dorthin, auch nicht mit der früheren Bestätigung nur für den Beleg", async () => {
      for (const iban of ["", KONTAKT_IBAN]) {
        const contact = await contacts.createContact(actor, contactInput(iban));
        const id = await bookedEInvoice(contact.id);
        const bestaetigen = () => bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: iban || null, rechnungsIban: RECHNUNG_IBAN });
        await bestaetigen();
        await bank.saveDocumentIban(actor, id, contact.id, alsWeitere);
        const { version, bankverbindungen } = (await contacts.getContact(contact.id))!.contact;
        await setKontaktBankverbindungen(actor, {
          id: contact.id,
          version,
          bankverbindungen: bankverbindungen.map((b) => (b.iban === RECHNUNG_IBAN ? { ...b, bevorzugt: false, aktiv: false } : b)),
        });
        expect(await candidate(id)).toMatchObject({ iban: null, ibanDecisionNeeded: true });
        // Und lässt sich am Beleg allein nicht wieder freigeben
        await expect(bestaetigen()).rejects.toThrow("im Kontakt deaktiviert");
        await leeren(sql)`truncate document_iban_decisions, journal_lines, journal_entries, document_amounts, documents cascade`;
      }
    });

    it("ohne Kontakt am Beleg geht es nicht", async () => {
      const id = await bookedEInvoice(null);
      const contact = await contacts.createContact(actor, contactInput(""));
      await expect(bank.saveDocumentIban(actor, id, contact.id, alsWeitere)).rejects.toThrow("Am Beleg hängt kein Kontakt");
    });

    it("schon vor dem Buchen, weil es nur den Kontakt ändert", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const { id } = await documents.uploadDocument(actor, { bytes: einvoice(), filename: "RE-2026-0815.xml" });
      await sql`update documents set supplier_contact_id = ${contact.id} where id = ${id}`;
      await bank.saveDocumentIban(actor, id, contact.id, alsWeitere);
      expect(await bank.documentIbanCheck(id)).toEqual({ art: "gleich", rechnungsIban: RECHNUNG_IBAN });
      await documents.deleteDocument(actor, id);
    });

    it("eine deaktivierte Bankverbindung ist nicht bekannt und gilt erst nach „Im Kontakt speichern“ wieder", async () => {
      const contact = await contacts.createContact(actor, {
        ...contactInput(""),
        bankverbindungen: [
          { iban: KONTAKT_IBAN, bevorzugt: true },
          { iban: RECHNUNG_IBAN, bezeichnung: "Altes Konto", aktiv: false },
        ],
      });
      const id = await bookedEInvoice(contact.id);
      expect(await candidate(id)).toMatchObject({ iban: null, ibanDecisionNeeded: true });
      expect((await bank.lieferantBank(id))?.bankverbindungen).toHaveLength(2);
      await bank.saveDocumentIban(actor, id, contact.id, { iban: RECHNUNG_IBAN });
      expect(await kontaktBank(contact.id)).toMatchObject({ bankverbindungen: [{ iban: KONTAKT_IBAN }, { bezeichnung: "Altes Konto", aktiv: true }] });
      expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, problem: null });
    });
  });

  describe("mehrere Bankverbindungen am Kontakt (#915)", () => {
    const zweite = { iban: RECHNUNG_IBAN, bic: "BYLADEM1001", kontoinhaber: "Netzwerk Hosting Verwaltungs GmbH", bezeichnung: "Zweitkonto" };
    const mitZweiKonten = () =>
      contacts.createContact(actor, { ...contactInput(""), bankverbindungen: [{ iban: KONTAKT_IBAN, bezeichnung: "Hausbank", bevorzugt: true }, zweite] });
    const empfaenger = async (id: string) => {
      const { id: transferId } = await transfer(id);
      return (await bank.sepaTransferFile(transferId))!.xml.match(/<CdtTrfTxInf>[\s\S]*<\/CdtTrfTxInf>/)![0];
    };

    it("eine E-Rechnung mit der zweiten IBAN sperrt nicht; die Datei geht dorthin, mit BIC und Kontoinhaber von dort", async () => {
      const id = await bookedEInvoice((await mitZweiKonten()).id);
      expect(await bank.documentIbanCheck(id)).toEqual({ art: "gleich", rechnungsIban: RECHNUNG_IBAN });
      const xml = await empfaenger(id);
      expect(xml).toContain(`<IBAN>${RECHNUNG_IBAN}</IBAN>`);
      expect(xml).toContain("<BICFI>BYLADEM1001</BICFI>");
      expect(xml).toContain("<Nm>Netzwerk Hosting Verwaltungs GmbH</Nm>");
    });

    it("am Beleg lässt sich eine andere Bankverbindung des Kontakts wählen; die Wahl steht in der Tabelle der Entscheidungen", async () => {
      const id = await bookedEInvoice((await mitZweiKonten()).id);
      await bank.decideDocumentIban(actor, id, { wahl: "bankverbindung", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
      expect(await candidate(id)).toMatchObject({ iban: KONTAKT_IBAN, ibanSource: "kontakt", problem: null, warning: "Am Beleg entschieden: Hausbank" });
      expect(await empfaenger(id)).toContain(`<IBAN>${KONTAKT_IBAN}</IBAN>`);
      expect(await sql`select wahl, kontakt_iban from document_iban_decisions`).toEqual([{ wahl: "bankverbindung", kontakt_iban: KONTAKT_IBAN }]);
    });

    it("ohne E-Rechnung geht die Datei an die bevorzugte, am Beleg ist die zweite wählbar", async () => {
      const id = await bookedEInvoice((await mitZweiKonten()).id);
      // Beleg ohne IBAN aus einer E-Rechnung, etwa ein PDF
      await sql`alter table documents disable trigger user`;
      await sql`update documents set extracted_by = null where id = ${id}`;
      await sql`alter table documents enable trigger user`;
      expect(await candidate(id)).toMatchObject({ iban: KONTAKT_IBAN, warning: null });
      await bank.decideDocumentIban(actor, id, { wahl: "bankverbindung", kontaktIban: RECHNUNG_IBAN, rechnungsIban: null });
      expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, warning: "Am Beleg entschieden: Zweitkonto" });
    });

    it("wählbar ist nur eine aktive Bankverbindung dieses Kontakts; wird die gewählte deaktiviert, gilt wieder die Regel", async () => {
      const contact = await mitZweiKonten();
      const id = await bookedEInvoice(contact.id);
      const waehlen = (kontaktIban: string) => bank.decideDocumentIban(actor, id, { wahl: "bankverbindung", kontaktIban, rechnungsIban: RECHNUNG_IBAN });
      await expect(waehlen("DE44500105175407324931")).rejects.toThrow("Die IBANs haben sich geändert");
      await waehlen(KONTAKT_IBAN);
      await contacts.updateContact(actor, contact.id, {
        ...contactInput(""),
        bankverbindungen: [
          { iban: KONTAKT_IBAN, aktiv: false },
          { ...zweite, bevorzugt: true },
        ],
      });
      expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, warning: null });
      await expect(waehlen(KONTAKT_IBAN)).rejects.toThrow("Die IBANs haben sich geändert");
    });

    it("eine fremde IBAN sperrt wie bei einer einzigen Bankverbindung", async () => {
      const contact = await contacts.createContact(actor, {
        ...contactInput(""),
        bankverbindungen: [{ iban: KONTAKT_IBAN, bevorzugt: true }, { iban: "DE44500105175407324931" }],
      });
      const id = await bookedEInvoice(contact.id);
      expect(await bank.documentIbanCheck(id)).toMatchObject({ art: "abweichend", kontaktIban: KONTAKT_IBAN });
      expect(await candidate(id)).toMatchObject({ iban: null, ibanDecisionNeeded: true });
    });

    it("im Bankabgleich zählen alle aktiven als IBAN des Lieferanten", async () => {
      const id = await bookedEInvoice((await mitZweiKonten()).id);
      const posten = (await bank.openItems()).find((i) => i.type === "document" && i.id === id);
      expect(posten?.partyIbans).toEqual([KONTAKT_IBAN, RECHNUNG_IBAN]);
    });
  });

  it("ohne Kontakt am Beleg: bestätigen geht; „IBAN des Kontakts“ gibt es hier nicht", async () => {
    const id = await bookedEInvoice(null);
    expect(await candidate(id)).toMatchObject({ iban: null, ibanDecisionNeeded: true });
    await expect(bank.decideDocumentIban(actor, id, { wahl: "kontakt", kontaktIban: null, rechnungsIban: RECHNUNG_IBAN })).rejects.toThrow(
      "Ohne IBAN im Kontakt",
    );
    await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: null, rechnungsIban: RECHNUNG_IBAN });
    expect(await candidate(id)).toMatchObject({ iban: RECHNUNG_IBAN, problem: null });
  });

  it("keine IBAN in der E-Rechnung (BT-84 nur eine Kontonummer): kommt nicht in den Kontakt, den das Kontaktformular sonst nicht mehr speichert", async () => {
    // BT-84 „Payment account identifier“ muss keine IBAN sein; @haben/dokumente übernimmt den Wert ungeprüft
    const kaputt = new TextEncoder().encode(new TextDecoder().decode(einvoice()).replace("DE02 1203 0000 0000 2020 51", "0000202051"));
    const contact = await contacts.createContact(actor, contactInput(""));
    const id = await bookedEInvoice(contact.id, kaputt);
    await expect(bank.saveDocumentIban(actor, id, contact.id, { iban: "0000202051" })).rejects.toThrow("keine gültige IBAN");
    const [kontakt] = await sql`select iban from contacts where id = ${contact.id}`;
    expect(kontakt!.iban).toBe("");
  });

  it("bestätigen erst am gebuchten Beleg", async () => {
    const contact = await contacts.createContact(actor, contactInput(""));
    const { id } = await documents.uploadDocument(actor, { bytes: einvoice(), filename: "RE-2026-0815.xml" });
    await sql`update documents set supplier_contact_id = ${contact.id} where id = ${id}`;
    await expect(bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: null, rechnungsIban: RECHNUNG_IBAN })).rejects.toThrow(
      "nach dem Buchen",
    );
  });

  it("ein noch nicht gebuchter Beleg bleibt löschbar: entschieden wird erst am gebuchten Beleg", async () => {
    const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
    const { id } = await documents.uploadDocument(actor, { bytes: einvoice(), filename: "RE-2026-0815.xml" });
    await sql`update documents set supplier_contact_id = ${contact.id} where id = ${id}`;
    expect(await bank.documentIbanCheck(id)).toMatchObject({ art: "abweichend" });
    // Eine nur anhängbare Entscheidung am offenen Beleg hielte ihn per Fremdschlüssel fest
    await expect(bank.decideDocumentIban(actor, id, { wahl: "kontakt", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN })).rejects.toThrow(
      "nach dem Buchen",
    );

    await documents.deleteDocument(actor, id);
    expect(await sql`select 1 from documents where id = ${id}`).toHaveLength(0);
  });

  describe("im Bankabgleich (#486)", () => {
    /** IBANs, die der Bankabgleich dem Beleg als IBAN des Lieferanten zurechnet */
    const partyIbans = async (id: string) => (await bank.openItems()).find((i) => i.type === "document" && i.id === id)?.partyIbans;

    it("abweichend und nicht entschieden: die IBAN der E-Rechnung ist nicht „IBAN des Lieferanten“, der Vorschlag kommt über den Betrag", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const id = await bookedEInvoice(contact.id);
      expect(await partyIbans(id)).toEqual([KONTAKT_IBAN]);

      const { id: bankAccountId } = await account();
      await bank.importStatement(
        actor,
        { bytes: dkbCsv([outgoing("18.09.26", "Netzwerk Hosting GmbH", RECHNUNG_IBAN, "Rechnung", "-215,63")]), filename: "a.csv" },
        bankAccountId,
      );
      const [tx] = await sql`select id from bank_transactions`;
      const suggestion = (await bank.transactionDetail(tx!.id))?.suggestions.find((s) => s.item.id === id);
      expect(suggestion?.reasons).toContain("Betrag stimmt exakt");
      expect(suggestion?.reasons).not.toContain("IBAN des Lieferanten");
    });

    it("IBAN des Kontakts behalten: die der E-Rechnung zählt nicht", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const id = await bookedEInvoice(contact.id);
      await bank.decideDocumentIban(actor, id, { wahl: "kontakt", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
      expect(await partyIbans(id)).toEqual([KONTAKT_IBAN]);
    });

    it("IBAN der E-Rechnung nur für diesen Beleg: sie zählt, die des Kontakts weiterhin", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const id = await bookedEInvoice(contact.id);
      await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
      expect((await partyIbans(id))?.toSorted()).toEqual([KONTAKT_IBAN, RECHNUNG_IBAN].toSorted());
    });

    it("Kontakt ohne IBAN: die IBAN der E-Rechnung zählt erst nach „Übernehmen“", async () => {
      const contact = await contacts.createContact(actor, contactInput(""));
      const id = await bookedEInvoice(contact.id);
      expect(await partyIbans(id)).toEqual([]);
      await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: null, rechnungsIban: RECHNUNG_IBAN });
      expect(await partyIbans(id)).toEqual([RECHNUNG_IBAN]);
    });

    it("gleiche IBAN wie im Kontakt: zählt wie bisher", async () => {
      const contact = await contacts.createContact(actor, contactInput("de02 1203 0000 0000 2020 51"));
      const id = await bookedEInvoice(contact.id);
      expect(await partyIbans(id)).toEqual([RECHNUNG_IBAN]);
    });

    it("die IBAN einer erzeugten SEPA-Überweisung zählt weiter, auch wenn danach anders entschieden ist", async () => {
      const contact = await contacts.createContact(actor, contactInput(KONTAKT_IBAN));
      const id = await bookedEInvoice(contact.id);
      await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
      await transfer(id);
      await bank.decideDocumentIban(actor, id, { wahl: "kontakt", kontaktIban: KONTAKT_IBAN, rechnungsIban: RECHNUNG_IBAN });
      expect((await partyIbans(id))?.toSorted()).toEqual([KONTAKT_IBAN, RECHNUNG_IBAN].toSorted());
    });
  });

  it("ein Beleg ohne E-Rechnung hat nichts abzugleichen", async () => {
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]), filename: "beleg.jpg" });
    expect(await bank.documentIbanCheck(id)).toEqual({ art: "keine" });
  });
});
