import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Anders abgebucht als im Dauerbeleg (#4053): „Software“ über 49,00 € (41,18 € und 7,82 € Steuer) zum 12.06.2026, der
 * Lieferant steht mit IBAN in den Kontakten. Namen, Beträge und IBANs sind erfunden.
 */

const KONTO = "DE89370400440532013000";
const LIEFERANT = "DE75512108001245126199";

describe.skipIf(!testDatabaseUrl)("Dauerbeleg mit neuem Preis im Bankabgleich (Postgres, #4053)", () => {
  let bank: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let dauer: typeof import("../belege/dauerbelege.ts");
  let lauf: typeof import("../belege/dauerbelege-lauf.ts");
  let documents: typeof import("../belege/documents.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    dauer = await import("../belege/dauerbelege.ts");
    lauf = await import("../belege/dauerbelege-lauf.ts");
    documents = await import("../belege/documents.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_cancellations, write_offs, allocations, bank_transactions, bank_imports, bank_accounts, cash_entries,
      journal_lines, journal_entries, document_splits, document_amounts, documents, recurring_documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
  });

  const lieferant = async (iban = LIEFERANT) =>
    (
      await contacts.createContact(actor, {
        kundennummer: "",
        name: "Tarifwerk Software GmbH",
        strasse: "Teststraße 2",
        plz: "93047",
        ort: "Regensburg",
        land: "DE",
        email: "",
        ustId: "",
        iban,
        leitwegId: "",
        defaultFormat: null,
        isCustomer: false,
        isSupplier: true,
      })
    ).id;

  type Vorlage = Partial<import("../belege/dauerbelege.ts").DauerbelegInput>;
  const software = (supplierContactId: string | null, felder: Vorlage = {}) => ({
    name: "Software",
    supplierName: "Tarifwerk Software GmbH",
    supplierUstId: "",
    supplierContactId,
    reference: "",
    payment: "bank" as const,
    amounts: [{ taxRate: 1900 as const, net: 41_18, tax: 7_82, category: "sonstiges" as const }],
    taxShown: true,
    note: "",
    recurrence: "P1M" as const,
    nextDate: "2026-06-12",
    endDate: null,
    dueDays: 0,
    ...felder,
  });
  const anlegen = (eingabe: ReturnType<typeof software>) =>
    dauer.createDauerbeleg(actor, eingabe, { bytes: new TextEncoder().encode(`%PDF-1.4\n% ${eingabe.name}\n%%EOF\n`), filename: "vertrag.pdf" });
  /** Dauerbeleg mit seinem angelegten, ungebuchten Beleg vom 12.06.2026 */
  async function mitBeleg(supplierContactId: string | null, felder: Vorlage = {}) {
    const { id } = await anlegen(software(supplierContactId, felder));
    await lauf.runDueDauerbelege("2026-06-12");
    const [beleg] = await sql<{ id: string }[]>`select id from documents where recurring_document_id = ${id}`;
    return { id, belegId: beleg!.id };
  }

  /** Umsatz importieren, Betrag wie im Kontoauszug; gibt seine Id zurück */
  async function abbuchung(betrag: string, tag = "12.06.26", iban = LIEFERANT) {
    const richtung = betrag.startsWith("-") ? "Ausgang" : "Eingang";
    const csv =
      `"Girokonto";"${KONTO}"\n""\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${tag}";"${tag}";"Gebucht";"Testfirma";"TWS";"Monatsabo";"${richtung}";"${iban}";"${betrag}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "konto.csv" }, null);
    const [umsatz] = await sql<{ id: string }[]>`select id from bank_transactions order by created_at desc, id limit 1`;
    return umsatz!.id;
  }

  const detail = async (id: string) => (await bank.transactionDetail(id))!;
  const hinweise = async (id: string) => (await detail(id)).dauerbelegPreise.map((p) => [p.name, p.bisher, p.neu]);
  const aufgaben = async () => (await bank.umsaetzeMitNeuemPreis()).map((u) => [u.umsatzId, u.preise.map((p) => p.name)]);

  it("59,00 € statt 49,00 €: kein „Buchen und zuordnen“ für den alten Betrag, sondern Hinweis und Aufgabe", async () => {
    const { id, belegId } = await mitBeleg(await lieferant());
    const umsatz = await abbuchung("-59,00");
    // IBAN und Datum ergeben zusammen einen Vorschlag; gebucht würden 49,00 €, 10,00 € blieben offen
    expect((await detail(umsatz)).dauerbelege).toEqual([]);
    expect((await detail(umsatz)).dauerbelegPreise).toEqual([
      { belegId, dauerbelegId: id, name: "Software", termin: "2026-06-12", bisher: 49_00, neu: 59_00, dauerbelegAngepasst: false, uebernehmbar: true },
    ]);
    expect(await aufgaben()).toEqual([[umsatz, ["Software"]]]);
  });

  it("49,00 € wie im Dauerbeleg: Vorschlag wie bisher, kein Hinweis; der Klick bucht und ordnet zu", async () => {
    const { belegId } = await mitBeleg(await lieferant());
    const umsatz = await abbuchung("-49,00");
    const { dauerbelege, dauerbelegPreise } = await detail(umsatz);
    expect(dauerbelege.map((d) => [d.item.id, d.amount])).toEqual([[belegId, -49_00]]);
    expect(dauerbelegPreise).toEqual([]);
    expect(await aufgaben()).toEqual([]);
    await lauf.bookAndAllocateDauerbeleg(actor, { documentId: belegId, transactionId: umsatz });
    expect((await detail(umsatz)).transaction.open).toBe(0);
  });

  // 49,00 € ± 24,50 €; Termin 12.06., also 02.06. bis 22.06.
  it.each([
    ["-39,00", "12.06.26", true],
    ["-73,50", "12.06.26", true],
    ["-73,51", "12.06.26", false],
    ["-24,50", "12.06.26", true],
    ["-24,49", "12.06.26", false],
    ["-59,00", "02.06.26", true],
    ["-59,00", "01.06.26", false],
    ["-59,00", "22.06.26", true],
    ["-59,00", "23.06.26", false],
    ["59,00", "12.06.26", false],
  ])("%s € am %s: am Umsatz und in der Übersicht dieselben Grenzen", async (betrag, tag, erwartet) => {
    await mitBeleg(await lieferant());
    const umsatz = await abbuchung(betrag, tag);
    expect((await detail(umsatz)).dauerbelege).toEqual([]);
    expect(await hinweise(umsatz)).toHaveLength(erwartet ? 1 : 0);
    expect(await aufgaben()).toHaveLength(erwartet ? 1 : 0);
  });

  it("ohne IBAN am Kontakt, ohne Kontakt oder bei anderer IBAN kein Hinweis", async () => {
    await mitBeleg(null);
    await mitBeleg(await lieferant(""), { name: "Ohne IBAN" });
    await mitBeleg(await lieferant("DE12500105170648489890"), { name: "Andere IBAN" });
    const umsatz = await abbuchung("-59,00");
    expect(await hinweise(umsatz)).toEqual([]);
    expect(await aufgaben()).toEqual([]);
  });

  it("zwei Dauerbelege desselben Lieferanten: beide, bis einer angepasst ist", async () => {
    const kontakt = await lieferant();
    const { id } = await mitBeleg(kontakt);
    const hosting = { name: "Hosting", amounts: [{ taxRate: 1900 as const, net: 37_82, tax: 7_18, category: "sonstiges" as const }] };
    await mitBeleg(kontakt, hosting);
    const umsatz = await abbuchung("-59,00");
    expect((await hinweise(umsatz)).sort()).toEqual([
      ["Hosting", 45_00, 59_00],
      ["Software", 49_00, 59_00],
    ]);
    expect((await aufgaben())[0]![1]).toHaveLength(2);

    // „Ab jetzt 59,00 €“ gespeichert: Die Aufgabe ist weg, am Umsatz bleibt der alte Beleg zu prüfen
    const neu = { amounts: [{ taxRate: 1900 as const, net: 49_58, tax: 9_42, category: "sonstiges" as const }], nextDate: "2026-07-12" };
    await dauer.updateDauerbeleg(actor, id, software(kontakt, neu), null);
    expect(await aufgaben()).toEqual([]);
    expect((await detail(umsatz)).dauerbelegPreise).toMatchObject([{ name: "Software", bisher: 49_00, dauerbelegAngepasst: true, uebernehmbar: false }]);
  });

  it("Beleg auf 59,00 € geändert: Hinweis und Aufgabe weg, jetzt passt der Betrag", async () => {
    const { belegId } = await mitBeleg(await lieferant());
    const umsatz = await abbuchung("-59,00");
    await belegAendern(belegId, { amounts: [{ taxRate: 1900, net: 49_58, tax: 9_42 }] });
    expect(await hinweise(umsatz)).toEqual([]);
    expect(await aufgaben()).toEqual([]);
    expect((await detail(umsatz)).dauerbelege.map((d) => d.item.id)).toEqual([belegId]);
  });

  /** Beleg wie auf der Belegseite speichern */
  async function belegAendern(id: string, felder: Partial<Parameters<typeof mitKontierung>[0]>) {
    const [{ kontakt }] = (await sql`select supplier_contact_id as kontakt from documents where id = ${id}`) as unknown as [{ kontakt: string | null }];
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Tarifwerk Software GmbH",
        supplierUstId: "",
        supplierContactId: kontakt,
        invoiceNumber: "R-1",
        documentDate: "2026-06-12",
        dueDate: null,
        category: "sonstiges",
        payment: "bank",
        note: "",
        reverseCharge: null,
        currency: "EUR",
        exchangeRate: null,
        amounts: [{ taxRate: 1900, net: 41_18, tax: 7_82 }],
        ...felder,
      }),
    );
  }

  it("Beleg in Fremdwährung: kein Hinweis, der Betrag in Euro steht erst mit dem Kurs fest", async () => {
    const { belegId } = await mitBeleg(await lieferant());
    await sql`update documents set currency = 'USD' where id = ${belegId}`;
    const umsatz = await abbuchung("-59,00");
    expect(await hinweise(umsatz)).toEqual([]);
    expect(await aufgaben()).toEqual([]);
  });

  it.each([
    ["beendeter Dauerbeleg", (id: string) => sql`update recurring_documents set status = 'beendet' where id = ${id}`],
    ["Beleg auf § 13b umgestellt", (id: string) => sql`update documents set reverse_charge = 'eu' where recurring_document_id = ${id}`],
  ])("%s: Hinweis nur zum Prüfen des Belegs", async (_fall, umstellen) => {
    const { id } = await mitBeleg(await lieferant());
    await umstellen(id);
    const umsatz = await abbuchung("-59,00");
    expect((await detail(umsatz)).dauerbelegPreise).toMatchObject([{ name: "Software", uebernehmbar: false }]);
  });

  it("schon teilweise zugeordnet: kein Hinweis", async () => {
    await mitBeleg(await lieferant());
    const umsatz = await abbuchung("-59,00");
    await bank.allocate(actor, { kind: "privat", transactionId: umsatz, amount: -5_00 });
    expect((await detail(umsatz)).transaction.open).toBe(-54_00);
    expect(await hinweise(umsatz)).toEqual([]);
    expect(await aufgaben()).toEqual([]);
  });

  it("bleibt nach einer Teilzuordnung genau der Betrag des Belegs offen, ist er wieder der Vorschlag", async () => {
    const { belegId } = await mitBeleg(await lieferant());
    const umsatz = await abbuchung("-59,00");
    await bank.allocate(actor, { kind: "privat", transactionId: umsatz, amount: -10_00 });
    expect((await detail(umsatz)).dauerbelege.map((d) => d.item.id)).toEqual([belegId]);
    expect(await hinweise(umsatz)).toEqual([]);
  });

  it("mehrere Abbuchungen über Monate: alle, die älteste zuerst", async () => {
    await mitBeleg(await lieferant());
    const juni = await abbuchung("-59,00", "22.06.26");
    const iban = "DE12500105170648489890";
    await mitBeleg(await lieferant(iban), { name: "Hosting", recurrence: "P1Y", nextDate: "2026-05-12" });
    const mai = await abbuchung("-59,00", "02.05.26", iban);
    expect(await aufgaben()).toEqual([
      [mai, ["Hosting"]],
      [juni, ["Software"]],
    ]);
  });

  it("Verdacht auf Doppelimport: weder Hinweis noch Aufgabe", async () => {
    await mitBeleg(await lieferant());
    const umsatz = await abbuchung("-59,00");
    const original = await abbuchung("-59,00", "01.01.26");
    await sql`insert into bank_duplicate_reviews (transaction_id, original_transaction_id) values (${umsatz}, ${original})`;
    expect(await hinweise(umsatz)).toEqual([]);
    expect(await aufgaben()).toEqual([]);
  });

  it("ausgeschlossenes Konto: keine Aufgabe", async () => {
    await mitBeleg(await lieferant());
    await abbuchung("-59,00");
    await sql`update bank_accounts set open_by_default = false, excluded_at = now()`;
    expect(await aufgaben()).toEqual([]);
  });

  it("Ansehen ändert und bucht nichts", async () => {
    await mitBeleg(await lieferant());
    const umsatz = await abbuchung("-59,00");
    const stand = async () => [
      await sql`select id, status, gross, updated_at from documents`,
      await sql`select id, amounts, updated_at from recurring_documents`,
      await sql`select count(*)::int as n from allocations`,
      await sql`select count(*)::int as n from journal_entries`,
      await sql`select count(*)::int as n from audit_log`,
    ];
    const vorher = await stand();
    expect(await hinweise(umsatz)).toHaveLength(1);
    expect(await aufgaben()).toHaveLength(1);
    expect(await stand()).toEqual(vorher);
  });
});
