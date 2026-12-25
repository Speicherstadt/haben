import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const APRIL = { year: 2026, month: 4 };
const HEUTE = "2026-05-06";

describe.skipIf(!testDatabaseUrl)("Vorprüfung je Monat (Postgres, #4061)", () => {
  let sql: postgres.Sql;
  let vorpruefung: typeof import("./vorpruefung.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    vorpruefung = await import("./vorpruefung.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate psp_connections, allocations, bank_transactions, bank_imports, bank_accounts, document_amounts, documents, recurring_documents,
      recurring_invoices, invoice_lines, invoices, vat_returns, vat_frequencies, contact_versions, contacts, journal_lines, journal_entries, kleinunternehmer_changes, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, erste_voranmeldung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist', '2026-01')`;
  });

  async function umsatz(tag: string, betrag: number) {
    const [konto] = await sql<{ id: string }[]>`insert into bank_accounts (name, iban) values ('Girokonto', 'DE02120300000000202051')
      on conflict (iban) do update set name = excluded.name returning id`;
    const [import_] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto!.id}, 'auszug.csv', ${crypto.randomUUID()}, 'dkb-csv', 1, 0) returning id`;
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, dedup_hash, purpose, counterparty_name)
      values (${konto!.id}, ${import_!.id}, ${tag}, ${betrag}, ${crypto.randomUUID()}, 'Hosting', 'Rechenzentrum Süd')`;
    return konto!.id;
  }

  it("zählt dasselbe wie die Voranmeldung des Monats und nennt ein Konto, dessen Umsätze zu früh aufhören", async () => {
    const konto = await umsatz("2026-04-24", -2_000);
    const monat = await vorpruefung.monatsVorpruefung(APRIL, HEUTE);
    expect(monat.hinweise).toEqual([
      { tone: "warn", link: "/bank", konto, text: expect.stringContaining("„Girokonto“ nur bis 24.04.") },
      { tone: "warn", link: "/bank", bewegung: "abgang", text: expect.stringContaining("1 Ausgabe im Zeitraum ohne Beleg") },
    ]);
    expect(monat.hinweise).toEqual(await vorpruefung.vorpruefung(APRIL, await umsatzsteuer.computeVatFigures(APRIL), undefined, HEUTE));
    expect(monat.voranmeldung).toMatchObject({ key: "2026-04", stand: "offen" });
  });

  it("ein leerer Monat ist vollständig, sobald die Voranmeldung abgegeben ist", async () => {
    await sql`insert into vat_returns (year, month, status, kz83, sent_at) values (2026, 4, 'sent', 0, now())`;
    expect(await vorpruefung.monatsVorpruefung(APRIL, HEUTE)).toMatchObject({ hinweise: [], voranmeldung: { stand: "abgegeben" } });
  });

  it("ein Monat, der noch läuft, gilt bis zu seinem letzten Tag als laufend", async () => {
    const laeuft = async (heute: string) => (await vorpruefung.monatsVorpruefung(APRIL, heute)).laeuft;
    expect(await laeuft("2026-04-30")).toBe(true);
    expect(await laeuft("2026-05-01")).toBe(false);
  });

  it("Quartal: nennt die Voranmeldung des Quartals, vor dessen Ende als laufend", async () => {
    await umsatzsteuer.saveFrequency("test-user", { year: 2026, fromMonth: 1, frequency: "vierteljaehrlich" });
    const stand = async (heute: string) => (await vorpruefung.monatsVorpruefung(APRIL, heute)).voranmeldung;
    expect(await stand(HEUTE)).toMatchObject({ key: "2026-Q2", stand: "laeuft" });
    expect(await stand("2026-07-01")).toMatchObject({ key: "2026-Q2", stand: "offen" });
  });

  it("befreit: ohne Voranmeldung", async () => {
    await umsatzsteuer.saveFrequency("test-user", { year: 2026, fromMonth: 1, frequency: "keine" });
    expect(await vorpruefung.monatsVorpruefung(APRIL, HEUTE)).toMatchObject({ hinweise: [], voranmeldung: null });
  });

  it("Kleinunternehmer: ohne Voranmeldung und ohne Sätze zur Umsatzsteuer", async () => {
    const { wechseltageSetzen } = await import("../../db/test-protokoll.ts");
    await sql`update company set kleinunternehmer = true`;
    const [wechsel] = await sql<{ id: string }[]>`select id from kleinunternehmer_changes order by id desc limit 1`;
    await wechseltageSetzen(sql, { [wechsel!.id]: "2026-01-01" });
    await umsatz("2026-04-30", 5_000);
    await umsatz("2026-04-30", -2_000);
    const { hinweise, voranmeldung } = await vorpruefung.monatsVorpruefung(APRIL, HEUTE);
    expect(voranmeldung).toBeNull();
    expect(hinweise.map((h) => h.text)).toEqual(["1 Ausgabe im Zeitraum ohne Beleg oder Zuordnung.", "1 Zahlungseingang im Zeitraum noch nicht zugeordnet."]);
  });

  it("meldet eine fällige Vorlage, die der Lauf nicht angelegt hat", async () => {
    await sql`insert into recurring_documents (name, supplier_name, amounts, recurrence, anchor_day, start_date, next_date, sha256, filename, mime_type, size)
      values ('Miete', 'Nordlicht', '[]'::jsonb, 'P1M', 1, date '2026-01-01', date '2026-04-01', 'sha', 'm.pdf', 'application/pdf', 100)`;
    const texte = async (monat: number) => (await vorpruefung.monatsVorpruefung({ year: 2026, month: monat }, HEUTE)).hinweise.map((h) => h.text);
    expect(await texte(4)).toEqual(["1 Dauerbeleg ist fällig und noch nicht angelegt."]);
    expect(await texte(3)).toEqual([]);
  });
});
