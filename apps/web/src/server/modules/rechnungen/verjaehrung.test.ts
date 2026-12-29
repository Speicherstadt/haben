import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

describe.skipIf(!testDatabaseUrl)("Verjährung in den Kennzahlen der Übersicht (Postgres, #4379)", () => {
  let rechnungen: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate installment_plans, allocations, bank_transactions, bank_imports, bank_accounts, invoice_number_counters, write_offs, invoice_lines, invoices, contact_versions, contacts, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, versteuerung, kontenrahmen)
      values (1, 'Max Mustermann', 'Musterstraße 1', '93047', 'Regensburg', 'a@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'ist', 'SKR03')`;
    const [kunde] = await sql`insert into contacts (kundennummer, name, strasse, plz, ort, is_customer)
      values ('K1', 'Nordwerk GmbH', 'Hafenstraße 5', '20457', 'Hamburg', true) returning id`;
    contactId = kunde!.id;
  });

  async function rechnung(issueDate: string, leistung: string | null = issueDate, extra: Record<string, unknown> = {}) {
    const draft = await rechnungen.createDraft(actor, {
      contactId,
      issueDate,
      serviceFrom: leistung,
      serviceTo: leistung,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Std.", unitPrice: 10_000, taxRate: 1900 }],
      ...extra,
    } as never);
    return rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  const stand = async (heute: string) => (await rechnungen.invoiceSummary(heute)).verjaehrung;

  it("nennt offene Forderungen aus dem dritten Jahr zurück, erst ab Oktober", async () => {
    const alt = await rechnung("2023-03-10");
    await rechnung("2024-03-10");
    expect(await stand("2026-09-30")).toBeNull();
    expect(await stand("2026-10-01")).toEqual({
      jahr: 2026,
      count: 1,
      open: 11_900,
      erste: { id: alt.id, number: alt.number, customer: "Nordwerk GmbH" },
      bis: "2023-03-10",
    });
  });

  it("lässt bezahlte, ausgebuchte, stornierte Rechnungen und Entwürfe weg", async () => {
    const storniert = await rechnung("2023-03-10");
    await rechnungen.cancelInvoice(actor, storniert.id, "2026-10-15");
    await rechnungen.createDraft(actor, { contactId, issueDate: "2023-03-10", paymentTermDays: 14, lines: [] } as never);
    expect(await stand("2026-11-01")).toBeNull();
    const bank = await import("../bank/index.ts");
    const ausfall = await rechnung("2023-04-10");
    expect(await stand("2026-11-01")).toMatchObject({ count: 1 });
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: ausfall.id, date: "2026-10-31" });
    expect(await stand("2026-11-01")).toBeNull();
  });

  it("zählt bei Leistung vor und Fälligkeit nach dem Jahreswechsel das frühere Jahr", async () => {
    await rechnung("2024-01-05", "2023-12-20");
    expect(await stand("2026-11-01")).toMatchObject({ count: 1 });
    expect(await stand("2025-11-01")).toBeNull();
    expect(await stand("2027-11-01")).toBeNull();
  });

  it("meldet eine teilweise bezahlte Rechnung weiter, mit dem Rest", async () => {
    const alt = await rechnung("2023-03-10");
    const bank = await import("../bank/index.ts");
    const konto = await bank.createAccount(actor, { name: "Girokonto", iban: "DE89370400440532013000" });
    await bank.umsatzEintragen(actor, {
      id: crypto.randomUUID(),
      bankAccountId: konto.id,
      bookingDate: "2025-05-10",
      amount: 5_000,
      counterpartyName: "Nordwerk GmbH",
      ziel: { kind: "invoice", invoiceId: alt.id },
    });
    expect(await stand("2026-11-01")).toMatchObject({ count: 1, open: 6_900, erste: { id: alt.id } });
  });

  it("zieht eine offene Korrektur ab wie das Mahnwesen", async () => {
    const alt = await rechnung("2023-03-10");
    const korrektur = await rechnungen.createCorrection(actor, alt.id, "2023-05-01");
    await rechnungen.updateDraft(actor, korrektur.id, {
      contactId,
      issueDate: "2023-05-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Nachlass", quantity: -1000, unit: "Std.", unitPrice: 4_000, taxRate: 1900 }],
    } as never);
    await rechnungen.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand);
    expect(await stand("2026-11-01")).toMatchObject({ count: 1, open: 7_140 });
  });

  it("zählt eine Ersatzrechnung ab der ursprünglichen Leistung", async () => {
    const alt = await rechnung("2023-11-10", null);
    await rechnungen.cancelInvoice(actor, alt.id, "2024-02-01");
    const ersatz = await rechnungen.copyInvoice(actor, alt.id, "2024-02-01", { replacement: true });
    await rechnungen.finalizeInvoice(actor, ersatz.id, kleinunternehmerStand);
    expect(await stand("2026-11-01")).toMatchObject({ count: 1 });
  });

  it("lässt abgetretene Forderungen weg", async () => {
    await rechnung("2023-03-10", "2023-03-10", { factoring: { name: "Testfactor AG", iban: "DE02120300000000202051", notice: "Abgetreten." } });
    expect(await stand("2026-11-01")).toBeNull();
  });

  it("verlinkt eine Liste mit allen gezählten, auch bei Raten, die noch nicht fällig sind", async () => {
    const erste = await rechnung("2023-03-10");
    await rechnung("2023-04-10");
    const raten = [
      { dueDate: "2026-12-15", amount: 5_950 },
      { dueDate: "2027-01-15", amount: 5_950 },
    ];
    await rechnungen.ratenzahlungVereinbaren(actor, { invoiceId: erste.id, installments: raten }, "2026-10-15");
    const { filterRechnungen } = await import("../../../lib/rechnungsliste.ts");
    const stande = (await stand("2026-11-01"))!;
    const { treffer } = filterRechnungen(await rechnungen.listInvoices("2026-11-01"), { status: "offen", bis: stande.bis });
    expect(treffer).toHaveLength(stande.count);
    expect(stande.count).toBe(2);
  });

  it("nimmt bei Raten einer Vorauszahlung die Fälligkeit laut Rechnung", async () => {
    const a = await rechnung("2023-12-01", "2024-02-10");
    const raten = [
      { dueDate: "2024-03-15", amount: 5_950 },
      { dueDate: "2024-04-15", amount: 5_950 },
    ];
    await rechnungen.ratenzahlungVereinbaren(actor, { invoiceId: a.id, installments: raten }, "2023-12-10");
    expect(await stand("2026-11-01")).toMatchObject({ count: 1, erste: { id: a.id } });
    expect(await stand("2027-11-01")).toBeNull();
  });

  it("nimmt beim Leistungszeitraum sein Ende und zählt Rechnungen mit Raten ganz", async () => {
    const a = await rechnung("2023-03-10");
    const raten = [
      { dueDate: "2024-01-15", amount: 5_950 },
      { dueDate: "2025-01-15", amount: 5_950 },
    ];
    await rechnungen.ratenzahlungVereinbaren(actor, { invoiceId: a.id, installments: raten }, "2023-12-15");
    await rechnung("2023-06-10", "2022-12-01", { serviceTo: "2023-01-31" });
    expect(await stand("2025-11-01")).toBeNull();
    expect(await stand("2026-11-01")).toMatchObject({ count: 2, open: 23_800, erste: { id: a.id }, bis: "2023-06-10" });
    expect(await stand("2027-11-01")).toBeNull();
  });
});
