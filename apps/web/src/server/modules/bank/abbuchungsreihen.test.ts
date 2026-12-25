import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Regelmäßige Abbuchungen als Vorschlag für einen Dauerbeleg (#4063): welche Umsätze zählen, wann der Vorschlag entfällt und
 * dass „Nicht mehr vorschlagen“ bleibt. Die Regel für Betrag und Abstand prüft packages/core/src/dauerbeleg-erkennen.test.ts.
 */
describe.skipIf(!testDatabaseUrl)("Regelmäßige Abbuchungen (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const HEUTE = "2026-12-20";
  const IBAN_KONTO = "DE89370400440532013000";
  const IBAN_ABO = "DE75512108001245126199";
  const TAGE = ["2026-10-05", "2026-11-05", "2026-12-07"];
  let geschaeft: string;
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate recurring_document_dismissals, recurring_documents, contacts, audit_log, audit_chain, bank_private_marks, bank_neutralizations,
      allocations, journal_lines, journal_entries, bank_transactions, bank_imports, bank_accounts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'SKR03', 'ist')`;
    geschaeft = await konto("geschaeft", "Geschäftskonto", IBAN_KONTO);
  });

  async function konto(purpose: string, name: string, iban: string): Promise<string> {
    const [row] = await sql<{ id: string }[]>`insert into bank_accounts (name, iban, purpose) values (${name}, ${iban}, ${purpose}) returning id`;
    return row!.id;
  }

  interface Angaben {
    konto?: string;
    amount?: number;
    name?: string;
    iban?: string | null;
    currency?: string;
    purpose?: string;
  }

  async function umsatz(tag: string, a: Angaben = {}): Promise<string> {
    seq += 1;
    const accountId = a.konto ?? geschaeft;
    const [abruf] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${accountId}, 'umsatz.csv', ${String(seq).padStart(64, "0")}, 'swan', 1, 0) returning id`;
    const [row] = await sql<{ id: string }[]>`
      insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, counterparty_iban, purpose, dedup_hash)
      values (${accountId}, ${abruf!.id}, ${tag}, ${a.amount ?? -4_900}, ${a.currency ?? "EUR"}, ${a.name ?? "Tarifwerk Software GmbH"},
              ${a.iban === undefined ? IBAN_ABO : a.iban}, ${a.purpose ?? "Abo Zeiterfassung"}, ${`h${seq}`}) returning id`;
    return row!.id;
  }

  const abo = async (a: Angaben = {}, tage = TAGE) => {
    const ids: string[] = [];
    for (const tag of tage) ids.push(await umsatz(tag, a));
    return ids;
  };

  const dauerbeleg = (a: { name?: string; net?: number; tax?: number; status?: string; contactId?: string | null } = {}) =>
    sql`insert into recurring_documents (name, supplier_name, supplier_contact_id, status, amounts, recurrence, anchor_day, next_date, sha256, filename, mime_type, size)
      values ('Zeiterfassung', ${a.name ?? "Tarifwerk Software GmbH"}, ${a.contactId ?? null}, ${a.status ?? "aktiv"},
              ${JSON.stringify([{ taxRate: 1900, net: a.net ?? 4_118, tax: a.tax ?? 782, category: "software" }])}::text::jsonb, 'P1M', 5, '2027-01-05', ${"a".repeat(64)}, 'vertrag.pdf', 'application/pdf', 100)`;

  it("schlägt drei gleiche monatliche Abgänge einmal vor und bucht dabei nichts", async () => {
    const ids = await abo();
    const vorschlag = {
      schluessel: `iban:${IBAN_ABO}`,
      counterpartyName: "Tarifwerk Software GmbH",
      counterpartyIban: IBAN_ABO,
      amount: 4_900,
      recurrence: "P1M",
      anchorDay: 5,
      nextDate: "2027-01-05",
      transactionIds: ids.toReversed(),
    };
    expect(await bank.dauerbelegReihen(HEUTE)).toEqual([vorschlag]);
    // Derselbe Vorschlag an jedem Umsatz der Reihe
    for (const id of ids) expect(await bank.dauerbelegReiheZu(id, HEUTE)).toEqual(vorschlag);
    expect(await sql`select (select count(*)::int from recurring_documents) as vorlagen, (select count(*)::int from journal_entries) as buchungen`).toEqual([
      { vorlagen: 0, buchungen: 0 },
    ]);
  });

  it("schlägt zwei monatliche Abgänge nicht vor, zwei jährliche schon", async () => {
    const [id] = await abo({}, TAGE.slice(1));
    expect(await bank.dauerbelegReihen(HEUTE)).toEqual([]);
    expect(await bank.dauerbelegReiheZu(id!, HEUTE)).toBeNull();
    await abo({ name: "Nordlicht Versicherung AG", iban: null, amount: -36_000 }, ["2025-12-15", "2026-12-15"]);
    expect(await bank.dauerbelegReihen(HEUTE)).toMatchObject([{ counterpartyName: "Nordlicht Versicherung AG", recurrence: "P1Y", nextDate: "2027-12-15" }]);
  });

  it("zählt über zwei Geschäftskonten, aber weder private oder ausgeschlossene Konten noch Fremdwährung", async () => {
    const zweites = await konto("geschaeft", "Zweitkonto", "DE02120300000000202051");
    await umsatz(TAGE[0]!);
    await umsatz(TAGE[1]!);
    await umsatz(TAGE[2]!, { konto: zweites });
    expect(await bank.dauerbelegReihen(HEUTE)).toHaveLength(1);

    const privat = await konto("privat", "Privatkonto", "DE44500105175407324931");
    await abo({ konto: privat, name: "Fitness Nord", iban: null });
    await abo({ currency: "USD", name: "Cloud Hosting Inc", iban: null });
    expect(await bank.dauerbelegReihen(HEUTE)).toHaveLength(1);

    await sql`update bank_accounts set excluded_at = now() where id = ${zweites}`;
    expect(await bank.dauerbelegReihen(HEUTE)).toEqual([]);
  });

  it("lässt Geldtransit, Steuern und Minijob-Zentrale weg, auch solange sie offen sind", async () => {
    const ruecklage = "DE12500105170648489890";
    await konto("ruecklage", "Rücklage", ruecklage);
    await abo({ iban: ruecklage, name: "Max Mustermann", amount: -50_000 });
    await abo({ iban: null, name: "Finanzamt Regensburg", amount: -30_000 });
    await abo({ iban: null, name: "Knappschaft-Bahn-See Minijob-Zentrale", amount: -17_550 });
    expect(await bank.dauerbelegReihen(HEUTE)).toEqual([]);
  });

  it.each(["privat", "gebuehren"] as const)("eine Abbuchung als „%s“ gebucht schließt die ganze Reihe aus, aufgehoben zählt sie wieder", async (kind) => {
    const ids = await abo({}, ["2026-09-07", ...TAGE]);
    await bank.allocate(actor, { kind, transactionId: ids[0]!, amount: -4_900 });
    expect(await bank.dauerbelegReihen(HEUTE)).toEqual([]);
    expect(await bank.dauerbelegReiheZu(ids[3]!, HEUTE)).toBeNull();
    const [zuordnung] = await sql<{ id: string }[]>`select id from allocations`;
    await bank.reverseAllocation(actor, zuordnung!.id, HEUTE);
    expect((await bank.dauerbelegReihen(HEUTE)).map((r) => r.transactionIds)).toEqual([ids.toReversed()]);
  });

  it("zählt Umsätze weiter, die direkt auf eine Kategorie gebucht sind", async () => {
    const ids = await abo();
    await bank.allocate(actor, { kind: "kategorie", transactionId: ids[0]!, amount: -4_900, kategorie: { kategorie: "software", steuersatz: 0 } });
    expect((await bank.dauerbelegReihen(HEUTE)).map((r) => r.transactionIds)).toEqual([ids.toReversed()]);
  });

  it.each(["aktiv", "pausiert", "beendet"])("schlägt nichts vor, wenn es den Dauerbeleg schon gibt (%s)", async (status) => {
    const ids = await abo();
    await dauerbeleg({ status });
    expect(await bank.dauerbelegReihen(HEUTE)).toEqual([]);
    expect(await bank.dauerbelegReiheZu(ids[0]!, HEUTE)).toBeNull();
  });

  it("vergleicht den Dauerbeleg mit Betrag und Lieferant, auch über die IBAN des Kontakts", async () => {
    await abo();
    await dauerbeleg({ name: "Hafen Immobilien GmbH" });
    await dauerbeleg({ net: 5_000, tax: 950 });
    expect(await bank.dauerbelegReihen(HEUTE)).toHaveLength(1);
    const [kontakt] = await sql<{ id: string }[]>`insert into contacts (name, iban, is_supplier) values ('Zeitdienst', ${IBAN_ABO}, true) returning id`;
    await dauerbeleg({ name: "Zeitdienst", contactId: kontakt!.id });
    expect(await bank.dauerbelegReihen(HEUTE)).toEqual([]);
  });

  it("vergisst eine gekündigte Reihe, ein lange nicht eingelesenes Konto erst nach einem Jahr", async () => {
    await abo();
    // Kein Umsatz nach Dezember 2026: Das Konto ist nur nicht eingelesen
    expect(await bank.dauerbelegReihen("2027-11-30")).toHaveLength(1);
    expect(await bank.dauerbelegReihen("2028-02-01")).toEqual([]);
    // Ein späterer Umsatz zeigt, dass die Abbuchung im Januar ausblieb
    await umsatz("2027-01-20", { name: "Bäckerei Sonnenhof", iban: null, amount: -640 });
    expect(await bank.dauerbelegReihen("2027-01-20")).toEqual([]);
  });

  it("„Nicht mehr vorschlagen“ gilt für die Gegenpartei und bleibt nach dem nächsten Abruf", async () => {
    const ids = await abo();
    await abo({ amount: -9_900, purpose: "Zusatzpaket" });
    await abo({ name: "Funknetz Mobil GmbH", iban: null, amount: -2_999 });
    expect(await bank.dauerbelegReihen(HEUTE)).toHaveLength(3);
    await bank.dauerbelegNichtVorschlagen(actor, ids[0]!);
    // Ein zweiter Klick aus einem alten Fenster ändert nichts
    await bank.dauerbelegNichtVorschlagen(actor, ids[1]!);
    expect(await bank.dauerbelegReihen(HEUTE)).toMatchObject([{ counterpartyName: "Funknetz Mobil GmbH" }]);

    const naechster = await umsatz("2027-01-05", { iban: "DE75 5121 0800 1245 1261 99", name: "TARIFWERK" });
    expect(await bank.dauerbelegReiheZu(naechster, "2027-01-06")).toBeNull();
    expect(await sql`select counterparty from recurring_document_dismissals`).toEqual([{ counterparty: `iban:${IBAN_ABO}` }]);
    expect(await sql`select actor, action from audit_log where table_name = 'recurring_document_dismissals'`).toEqual([{ actor, action: "INSERT" }]);
  });

  it("meldet einen unbekannten Umsatz", async () => {
    await expect(bank.dauerbelegNichtVorschlagen(actor, "33333333-3333-4333-8333-333333333333")).rejects.toThrow("Umsatz nicht gefunden.");
    expect(await bank.dauerbelegReiheZu("33333333-3333-4333-8333-333333333333", HEUTE)).toBeNull();
  });
});
