import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { testfirma } from "../auswertungen/test-automatik.ts";

/*
 * Umbuchungen zwischen eigenen Konten ohne Klick (#4057, Stufe 1): nur mit dem Haken an beiden Konten und der IBAN des
 * anderen Kontos auf beiden Seiten, gebucht wie „Beide Seiten als Geldtransit buchen“. Nur Testdaten.
 */

const GESCHAEFT = "DE12120300001234567890";
const STEUER = "DE02120300000000202051";
const FREMD = "DE75512108001245126199";
const NICHTS = { gebucht: 0, fehler: [] };

interface Angaben {
  /** IBAN der Gegenpartei; ohne Angabe die des anderen Kontos */
  iban?: string | null;
  betrag?: number;
  currency?: string;
}

describe.skipIf(!testDatabaseUrl)("Umbuchungen ohne Klick (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let auto: typeof import("./auto-zuordnung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let geschaeft: string;
  let steuer: string;
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    auto = await import("./auto-zuordnung.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const konto = async (name: string, iban: string, purpose: string, automatik = true) =>
    (
      await sql<{ id: string }[]>`
        insert into bank_accounts (name, iban, purpose, auto_transfer_enabled) values (${name}, ${iban}, ${purpose}, ${automatik}) returning id`
    )[0]!.id;

  async function firma(...art: [kontenrahmen?: "SKR03" | "SKR04", versteuerung?: "ist" | "soll"]) {
    await leeren(
      sql,
    )`truncate audit_log, audit_chain, import_movements, import_batches, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    await testfirma(sql, ...art);
    geschaeft = await konto("Geschäftskonto", GESCHAEFT, "geschaeft");
    steuer = await konto("Steuerkonto", STEUER, "steuer");
  }

  beforeEach(() => firma());

  async function umsatz(kontoId: string, tag: string, amount: number, iban: string | null, currency = "EUR"): Promise<string> {
    seq += 1;
    const [abruf] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${kontoId}, 'umsatz.csv', ${String(seq).padStart(64, "0")}, 'swan', 1, 0) returning id`;
    const [row] = await sql<{ id: string }[]>`
      insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, counterparty_iban, purpose, dedup_hash)
      values (${kontoId}, ${abruf!.id}, ${tag}, ${amount}, ${currency}, 'Testfirma', ${iban}, 'Steuerrücklage', ${`h${seq}`}) returning id`;
    return row!.id;
  }
  const abgang = (tag: string, { iban = STEUER, betrag = 50_000, currency }: Angaben = {}) => umsatz(geschaeft, tag, -betrag, iban, currency);
  const zugang = (tag: string, { iban = GESCHAEFT, betrag = 50_000, currency }: Angaben = {}) => umsatz(steuer, tag, betrag, iban, currency);

  /** Umsätze mit einer Zuordnung */
  const zugeordnet = async () => (await sql<{ id: string }[]>`select distinct transaction_id as id from allocations`).map((z) => z.id).toSorted();

  const buchungen = () => sql<{ tag: string; text: string; konten: string[] }[]>`
    select e.date::text as tag, e.description as text, array_agg(l.account || ' ' || l.debit || ' ' || l.credit order by l.account) as konten
      from journal_entries e join journal_lines l on l.entry_id = e.id where e.source_type = 'allocation'
     group by e.id, e.date, e.description order by e.date, e.description`;

  it.each([
    ["SKR03", "soll"],
    ["SKR03", "ist"],
    ["SKR04", "soll"],
    ["SKR04", "ist"],
  ] as const)("bucht beide Seiten wie „Beide Seiten als Geldtransit buchen“ von Hand (%s, %s)", async (kontenrahmen, versteuerung) => {
    await firma(kontenrahmen, versteuerung);
    const paar = [await abgang("2026-10-01"), await zugang("2026-10-02")];
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 2, fehler: [] });
    expect(await zugeordnet()).toEqual(paar.toSorted());
    const ohneKlick = await buchungen();
    expect(ohneKlick).toHaveLength(2);

    await firma(kontenrahmen, versteuerung);
    await bank.allocateTransfer(actor, { transactionId: await abgang("2026-10-01"), counterpartId: await zugang("2026-10-02") });
    expect(ohneKlick).toEqual(await buchungen());
  });

  it.each([
    ["am Geschäftskonto", GESCHAEFT],
    ["am Steuerkonto", STEUER],
  ])("fehlt der Haken %s, bleibt es ein Vorschlag", async (_wo, iban) => {
    await sql`update bank_accounts set auto_transfer_enabled = false where iban = ${iban}`;
    await abgang("2026-10-01");
    await zugang("2026-10-02");
    expect(await auto.automatischZuordnen()).toEqual(NICHTS);
    expect(await zugeordnet()).toEqual([]);
  });

  it("der Haken für Zahlungseingänge bucht keine Umbuchung", async () => {
    await sql`update bank_accounts set auto_transfer_enabled = false, auto_allocation_enabled = true`;
    await abgang("2026-10-01");
    await zugang("2026-10-02");
    expect(await auto.automatischZuordnen()).toEqual(NICHTS);
  });

  it("zwei gleich hohe Überträge in denselben Tagen bleiben Vorschläge, einer mit anderem Betrag nicht", async () => {
    for (const tag of ["2026-10-01", "2026-10-02"]) {
      await abgang(tag);
      await zugang(tag);
    }
    const anderer = [await abgang("2026-10-01", { betrag: 30_000 }), await zugang("2026-10-01", { betrag: 30_000 })];
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 2, fehler: [] });
    expect(await zugeordnet()).toEqual(anderer.toSorted());
  });

  it("kann ein zweiter Umsatz die Gegenbuchung sein, bleibt alles offen, auch auf einem Konto ohne Haken", async () => {
    const drittes = await konto("Rücklage", "DE02100100100006820101", "ruecklage", false);
    await abgang("2026-10-01");
    await zugang("2026-10-02");
    await umsatz(drittes, "2026-10-03", 50_000, null);
    expect(await auto.automatischZuordnen()).toEqual(NICHTS);
  });

  it.each<[string, Angaben, Angaben]>([
    ["am Abgang fehlt die IBAN", { iban: null }, {}],
    ["am Zugang fehlt die IBAN", {}, { iban: null }],
    ["der Zugang nennt eine fremde IBAN", {}, { iban: FREMD }],
    ["der Betrag weicht um einen Cent ab", {}, { betrag: 50_001 }],
    ["fremde Währung", { currency: "USD" }, { currency: "USD" }],
  ])("bucht nicht: %s", async (_fall, aus, ein) => {
    await abgang("2026-10-01", aus);
    await zugang("2026-10-02", ein);
    expect(await auto.automatischZuordnen()).toEqual(NICHTS);
    expect(await zugeordnet()).toEqual([]);
  });

  it("fünf Tage Abstand reichen, sechs sind zu viel", async () => {
    await abgang("2026-10-01");
    await zugang("2026-10-07");
    const paar = [await abgang("2026-11-02", { betrag: 30_000 }), await zugang("2026-11-07", { betrag: 30_000 })];
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 2, fehler: [] });
    expect(await zugeordnet()).toEqual(paar.toSorted());
  });

  it("nicht mit einem Umsatz aus einer externen Quelle der REST-API: das Recht bank:importieren bucht nichts", async () => {
    await bank.addExternalSource(actor, { accountId: steuer, provider: "eigene-plattform", externalAccountId: "konto-1", cutoverDate: "2026-09-30" });
    const { importExternalBatch } = await import("./externe-quellen.ts");
    await abgang("2026-10-01");
    await importExternalBatch("api:test", {
      contractVersion: 1,
      provider: "eigene-plattform",
      externalAccountId: "konto-1",
      idempotencyKey: "lieferung-1",
      fetchedAt: "2026-10-03T08:00:00+02:00",
      coverage: { from: "2026-10-01", to: "2026-10-02" },
      part: { fetchId: "lieferung-1", index: 0, last: true },
      movements: [
        {
          sourceEventId: "E-1",
          component: "main",
          kind: "payment",
          bookingDate: "2026-10-02",
          amount: 50_000,
          currency: "EUR",
          counterpartyName: "Testfirma",
          counterpartyIban: GESCHAEFT,
          purpose: "Steuerrücklage",
        },
      ],
    });
    // Gegenprobe: Der Umsatz ist da und passt, von Hand lässt sich das Paar bestätigen
    expect(await sql`select id from bank_transactions where bank_account_id = ${steuer} and counterparty_iban = ${GESCHAEFT}`).toHaveLength(1);
    expect(await auto.automatischZuordnen()).toEqual(NICHTS);
  });

  it("mehrere Läufe zugleich buchen das Paar einmal und melden keinen Fehler", async () => {
    await abgang("2026-10-01");
    await zugang("2026-10-02");
    const laeufe = await Promise.all([auto.automatischZuordnen(), auto.automatischZuordnen(), auto.automatischZuordnen()]);
    expect(laeufe.flatMap((lauf) => lauf.fehler)).toEqual([]);
    expect(laeufe.reduce((summe, lauf) => summe + lauf.gebucht, 0)).toBe(2);
    expect(await sql`select id from allocations`).toHaveLength(2);
  });

  it("steht als „automatisch zugeordnet“ in der Liste und mit eigenem Akteur im Änderungsprotokoll", async () => {
    const paar = [await abgang("2026-10-01"), await zugang("2026-10-02")];
    await auto.automatischZuordnen();
    const akteure = await sql<{ actor: string }[]>`select actor from audit_log where table_name = 'allocations' and action = 'INSERT'`;
    expect(akteure.map((a) => a.actor)).toEqual([auto.AUTO_ZUORDNUNG_ACTOR, auto.AUTO_ZUORDNUNG_ACTOR]);
    const liste = await bank.listTransactions([geschaeft, steuer], "alle", "");
    expect(liste.map((z) => [z.id, z.automatisch]).toSorted()).toEqual(paar.map((id) => [id, true]).toSorted());
  });

  it("ein aufgehobener Umsatz bleibt offen, auch im nächsten Lauf", async () => {
    await abgang("2026-10-01");
    await zugang("2026-10-02");
    await auto.automatischZuordnen();
    for (const { id } of await sql<{ id: string }[]>`select id from allocations where reverses_id is null`) await bank.reverseAllocation(actor, id);
    const vorher = (await sql`select id from allocations`).length;
    expect(await auto.automatischZuordnen()).toEqual(NICHTS);
    expect(await sql`select id from allocations`).toHaveLength(vorher);
    expect((await bank.listTransactions([geschaeft, steuer], "offen", "")).map((z) => z.open).toSorted()).toEqual([-50_000, 50_000]);
  });

  it.each([
    ["des Abgangs", 9],
    ["des Zugangs", 10],
  ])("bucht nicht in den gemeldeten Monat %s und meldet es im stündlichen Lauf einmal", async (_seite, month) => {
    await sql`insert into vat_returns (year, month, status, kz81, kz86, kz66, kz83, sent_at) values (2026, ${month}, 'sent', 0, 0, 0, 0, now())`;
    await abgang("2026-09-30");
    await zugang("2026-10-01");
    const lauf = await auto.automatischZuordnen({ einmalMelden: true });
    expect(lauf).toEqual({ gebucht: 0, fehler: [expect.stringContaining("bleibt ein Vorschlag, sein Zeitraum ist schon gemeldet")] });
    expect(await auto.automatischZuordnen({ einmalMelden: true })).toEqual(NICHTS);
    expect(await zugeordnet()).toEqual([]);
  });

  it.each([
    ["stillgelegt", "closed_on = '2026-10-31'"],
    ["ausgeschlossen", "excluded_at = now()"],
  ])("bucht nicht, wenn ein Konto %s ist", async (_stand, setzen) => {
    await abgang("2026-10-01");
    await zugang("2026-10-02");
    await sql`update bank_accounts set ${sql.unsafe(setzen)} where id = ${steuer}`;
    expect(await auto.automatischZuordnen()).toEqual(NICHTS);
  });

  it("nur Geschäfts-, Steuer- und Rücklagenkonto haben den Haken; ein neuer Zweck schaltet ihn aus", async () => {
    await bank.updateAccount(actor, { id: steuer, name: "Steuerkonto", autoTransferEnabled: true });
    await expect(bank.updateAccount(actor, { id: steuer, name: "Privat", purpose: "privat", autoTransferEnabled: true })).rejects.toThrow(/Umbuchungen/);
    await bank.updateAccount(actor, { id: steuer, name: "Privat", purpose: "privat" });
    expect((await bank.listAccounts()).find((k) => k.id === steuer)).toMatchObject({ purpose: "privat", autoTransferEnabled: false });
    await expect(sql`update bank_accounts set auto_transfer_enabled = true where id = ${steuer}`).rejects.toThrow(/bank_accounts_auto_transfer/);
  });
});
