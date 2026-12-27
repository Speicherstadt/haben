import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

describe.skipIf(!testDatabaseUrl)("Wiederkehrende Rechnungen zusammenfassen (#2462, Postgres)", () => {
  let recurring: typeof import("./recurring.ts");
  let attachments: typeof import("./recurring-attachments.ts");
  let drafts: typeof import("./invoice-drafts.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  let contactId: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    recurring = await import("./recurring.ts");
    attachments = await import("./recurring-attachments.ts");
    drafts = await import("./invoice-drafts.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const kunde = (kundennummer: string, name: string) =>
    contacts.createContact(actor, {
      kundennummer,
      name,
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "rechnung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoices, recurring_invoices, invoice_number_counters,
      contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 123456',
              '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    contactId = (await kunde("10001", "Nordwerk Software GmbH")).id;
  });

  const line = (description: string, unitPrice: number) => ({ description, quantity: 1000, unit: "Psch." as const, unitPrice, taxRate: 1900 as const });

  const monatlich = (overrides: Partial<import("./recurring.ts").RecurringInput> = {}) => ({
    name: "A Wartung",
    active: true,
    contactId,
    format: "zugferd" as const,
    paymentTermDays: 14,
    note: "Vielen Dank.",
    taxTreatment: "regulaer" as const,
    exemptionReason: "",
    lines: [line("Wartung {monat}", 50_000)],
    recurrence: "P1M",
    nextDate: "2026-12-01",
    endDate: null,
    servicePeriod: "laufend" as const,
    mode: "entwurf" as const,
    ...overrides,
  });
  /** Jahresvorlage, deren Zeitraum wie der Monat im Dezember endet */
  const jaehrlich = (overrides: Partial<import("./recurring.ts").RecurringInput> = {}) =>
    monatlich({ name: "B Domain", recurrence: "P1Y", servicePeriod: "bis", lines: [line("Domain {jahr}", 12_000)], ...overrides });

  const run = (today = "2026-12-01") => recurring.runDueRecurring(today, kleinunternehmerStand);
  const rechnungen = async () => [
    ...(await sql`select id, status, number, service_from::text as von, service_to::text as bis, gross, note, recurring_id from invoices order by created_at, id`),
  ];
  const positionen = async () => [...(await sql`select description, detail from invoice_lines order by position`)].map((r) => ({ ...r }));
  const vorlagen = async () =>
    [...(await sql`select name, next_date::text as termin, last_error as fehler from recurring_invoices order by name`)].map((r) => ({ ...r }));

  it("legt für Vorlagen desselben Kunden am selben Termin eine Rechnung an, jede Position mit ihrem Zeitraum", async () => {
    await recurring.createRecurring(actor, monatlich());
    await recurring.createRecurring(actor, jaehrlich());
    expect(await run()).toMatchObject({ created: 1, errors: [] });
    const [rechnung, ...rest] = await rechnungen();
    expect(rest).toEqual([]);
    expect(rechnung).toMatchObject({ status: "draft", von: "2026-01-01", bis: "2026-12-31", note: "Vielen Dank." });
    expect(Number(rechnung!.gross)).toBe(73_780);
    expect(await positionen()).toEqual([
      { description: "Wartung Dezember", detail: "Leistungszeitraum: 01.–31.12.2026" },
      { description: "Domain 2026", detail: "Leistungszeitraum: 01.01.–31.12.2026" },
    ]);
    expect(await vorlagen()).toEqual([
      { name: "A Wartung", termin: "2027-01-01", fehler: null },
      { name: "B Domain", termin: "2027-12-01", fehler: null },
    ]);
  });

  it("lässt eine einzelne Vorlage wie bisher, ohne Zeitraum an der Position", async () => {
    await recurring.createRecurring(actor, monatlich());
    await run();
    expect(await positionen()).toEqual([{ description: "Wartung Dezember", detail: "" }]);
  });

  it.each([
    ["Zahlungsart oder Zahlungsziel", { paymentTermDays: 30 }],
    ["E-Rechnungsformat", { format: "xrechnung-cii" as const }],
    [
      "Umsatzsteuer",
      { taxTreatment: "steuerfrei" as const, exemptionReason: "Steuerfrei nach § 4 Nr. 12 UStG", lines: [{ ...line("Miete", 100), taxRate: 0 as const }] },
    ],
    ["Netto oder Brutto", { priceMode: "brutto" as const }],
    ["Monat, in dem die Leistung endet", { servicePeriod: "laufend" as const }],
  ])("fasst bei anderem Wert nicht zusammen: %s", async (_was, anders) => {
    await recurring.createRecurring(actor, monatlich());
    await recurring.createRecurring(actor, jaehrlich(anders));
    expect((await run()).created).toBe(2);
  });

  it("fasst verschiedene Kunden und verschiedene Termine nicht zusammen", async () => {
    const anderer = await kunde("10002", "Südwerk GmbH");
    await recurring.createRecurring(actor, monatlich());
    await recurring.createRecurring(actor, jaehrlich({ contactId: anderer.id }));
    await recurring.createRecurring(actor, jaehrlich({ name: "C Lizenz", nextDate: "2026-12-02" }));
    expect((await run("2026-12-02")).created).toBe(3);
  });

  it("bleibt Entwurf, sobald eine der Vorlagen Entwurf anlegt", async () => {
    await recurring.createRecurring(actor, monatlich({ mode: "festschreiben" }));
    await recurring.createRecurring(actor, jaehrlich());
    expect(await run()).toMatchObject({ created: 1, finalized: 0 });
    expect(await rechnungen()).toEqual([expect.objectContaining({ status: "draft", number: null })]);
  });

  it("schreibt fest und vergibt eine Nummer, wenn alle festschreiben", async () => {
    await recurring.createRecurring(actor, monatlich({ mode: "festschreiben" }));
    await recurring.createRecurring(actor, jaehrlich({ mode: "festschreiben" }));
    expect(await run()).toMatchObject({ created: 1, finalized: 1, mailed: 0, errors: [] });
    expect(await rechnungen()).toEqual([expect.objectContaining({ status: "final", number: "2026-001" })]);
    expect((await run()).created).toBe(0);
  });

  it("versendet nur, wenn alle Vorlagen versenden", async () => {
    await recurring.createRecurring(actor, monatlich({ mode: "festschreiben", sendByMail: true }));
    await recurring.createRecurring(actor, jaehrlich({ mode: "festschreiben" }));
    const result = await run();
    expect(result).toMatchObject({ finalized: 1, mailed: 0 });
    // Wer sich auf den Versand verlässt, erfährt, dass er ausbleibt; die andere Vorlage wollte keinen
    expect(result.errors).toEqual([expect.stringMatching(/^A Wartung: .*E-Mail nicht gesendet/)]);
    expect((await vorlagen()).map((v) => v.fehler)).toEqual([expect.stringContaining("E-Mail nicht gesendet"), null]);
  });

  it("legt beim zweiten Lauf nichts doppelt an, auch wenn die weitere Vorlage zurückgestellt wurde", async () => {
    await recurring.createRecurring(actor, monatlich());
    await recurring.createRecurring(actor, jaehrlich());
    await run();
    // So bliebe sie stehen, wenn der Lauf vor ihrem nächsten Termin abbräche
    await sql`update recurring_invoices set next_date = '2026-12-01' where name = 'B Domain'`;
    expect(await run()).toMatchObject({ created: 0, errors: [] });
    expect(await rechnungen()).toHaveLength(1);
    expect((await vorlagen())[1]).toMatchObject({ termin: "2027-12-01" });
  });

  it("zwei gleichzeitige Läufe legen die gemeinsame Rechnung nur einmal an", async () => {
    await recurring.createRecurring(actor, monatlich());
    await recurring.createRecurring(actor, jaehrlich());
    const results = await Promise.all([run(), run()]);
    expect(results.flatMap((r) => r.errors)).toEqual([]);
    expect(await rechnungen()).toHaveLength(1);
    expect(await positionen()).toHaveLength(2);
  });

  it("holt verpasste Termine nach und fasst nur den gemeinsamen zusammen", async () => {
    await recurring.createRecurring(actor, monatlich({ nextDate: "2026-11-01" }));
    await recurring.createRecurring(actor, jaehrlich());
    expect((await run()).created).toBe(2);
    expect((await sql`select count(*)::int as n from invoice_lines group by invoice_id order by n`).map((r) => r.n)).toEqual([1, 2]);
  });

  it("nimmt die Anhänge aller Vorlagen mit, dieselbe Datei nur einmal", async () => {
    const a = await recurring.createRecurring(actor, monatlich());
    const b = await recurring.createRecurring(actor, jaehrlich());
    const pdf = (filename: string, text: string) => ({ filename, mimeType: "application/pdf", bytes: Buffer.from(`%PDF-1.4\n${text}\n%%EOF`) });
    await attachments.addRecurringAttachment(actor, a.id, pdf("agb.pdf", "AGB"));
    await attachments.addRecurringAttachment(actor, b.id, pdf("agb.pdf", "AGB"));
    await attachments.addNextInvoiceAttachment(actor, b.id, pdf("nachweis.pdf", "Nachweis"));
    await run();
    expect((await sql`select filename from invoice_attachments order by filename`).map((r) => r.filename)).toEqual(["agb.pdf", "nachweis.pdf"]);
    expect(await attachments.listRecurringAttachments(b.id)).toHaveLength(1);
  });

  it("zeigt die Rechnung an jeder beteiligten Vorlage und löscht keine davon", async () => {
    await recurring.createRecurring(actor, monatlich());
    const b = await recurring.createRecurring(actor, jaehrlich());
    await run();
    const [rechnung] = await rechnungen();
    expect((await recurring.getRecurring(b.id))!.invoices).toEqual([expect.objectContaining({ id: rechnung!.id, recurringDate: "2026-12-01" })]);
    await expect(recurring.deleteRecurring(actor, b.id)).rejects.toThrow("Deaktiviere");
    expect(await recurring.invoiceIdsMergedFrom(b.id)).toEqual([rechnung!.id]);
    // Ohne den Entwurf ist sie wieder unbenutzt
    await drafts.deleteDraft(actor, rechnung!.id as string);
    expect(await recurring.deleteRecurring(actor, b.id)).toBe(true);
  });

  it("lässt bei einem Fehler alle beteiligten Termine fällig und nennt ihn an jeder Vorlage", async () => {
    await recurring.createRecurring(actor, monatlich({ paymentMethod: "lastschrift" }));
    await recurring.createRecurring(actor, jaehrlich({ paymentMethod: "lastschrift" }));
    const result = await run();
    expect(result.created).toBe(0);
    expect(await vorlagen()).toEqual([
      { name: "A Wartung", termin: "2026-12-01", fehler: expect.stringContaining("Lastschriftmandat") },
      { name: "B Domain", termin: "2026-12-01", fehler: expect.stringContaining("Lastschriftmandat") },
    ]);
  });

  it("legt für die übrigen Vorlagen weiter an, wenn eine die gemeinsame Rechnung scheitern lässt", async () => {
    const kaputt = await recurring.createRecurring(actor, monatlich({ nextDate: "2026-11-01" }));
    // Betrag jenseits von bigint: das Anlegen scheitert in Postgres
    await sql`update recurring_invoices set lines = jsonb_set(lines, '{0,unitPrice}', '100000000000000000000') where id = ${kaputt.id}`;
    await recurring.createRecurring(actor, monatlich({ name: "B Domain", nextDate: "2026-11-01" }));
    const result = await run();
    expect(result.created).toBe(2);
    expect(result.errors).toEqual([expect.stringMatching(/^A Wartung: Interner Fehler/)]);
    expect(await vorlagen()).toEqual([
      { name: "A Wartung", termin: "2026-11-01", fehler: expect.stringContaining("Interner Fehler") },
      { name: "B Domain", termin: "2027-01-01", fehler: null },
    ]);
  });

  it("lässt bei gescheitertem Festschreiben einen Entwurf stehen und meldet es an jeder Vorlage", async () => {
    await recurring.createRecurring(actor, monatlich({ mode: "festschreiben" }));
    await recurring.createRecurring(actor, jaehrlich({ mode: "festschreiben" }));
    await sql`update company set iban = ''`;
    expect(await run()).toMatchObject({ created: 1, finalized: 0 });
    for (const vorlage of await vorlagen()) expect(vorlage.fehler).toContain("Festschreiben fehlgeschlagen");
    expect(await rechnungen()).toHaveLength(1);
  });
});
