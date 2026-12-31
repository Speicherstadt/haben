import { GEFILTERTER_EXPORT } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bankkontoStand } from "../../../lib/kontenkarten.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Letzter bekannter Kontostand, wenn der neueste Import keinen nennt (#4343). Beträge in Cent, alles erfunden: Der Auszug
 * bis 14.12. endet mit 5.000,00 €, die Umsätze danach stehen in jedem Test daneben.
 */

const actor = "test-user";

type Import = {
  von: string | null;
  bis: string;
  anfang?: number;
  ende?: number;
  umsaetze?: [tag: string, betrag: number][];
  format?: string;
  warnungen?: string[];
};

describe.skipIf(!testDatabaseUrl)("Letzter bekannter Kontostand der Bank (Postgres, #4343)", () => {
  let bank: typeof import("./index.ts");
  let liquiditaet: typeof import("../liquiditaet/konten.ts");
  let sql: postgres.Sql;
  let konto: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    liquiditaet = await import("../liquiditaet/konten.ts");
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts, bank_opening_balances, import_sources, import_batches cascade`;
    konto = (await bank.createAccount(actor, { name: "Girokonto", iban: "DE02120300000000202051" })).id;
  });

  afterAll(async () => {
    await sql?.end();
  });

  async function importieren({ von, bis, anfang, ende, umsaetze = [], format = "camt053", warnungen = [] }: Import): Promise<string> {
    const [zeile] = await sql<{ id: string }[]>`insert into bank_imports
        (bank_account_id, filename, sha256, format, period_from, period_to, opening_balance, closing_balance, added, skipped, warnings)
      values (${konto}, 'auszug', ${crypto.randomUUID()}, ${format}, ${von}, ${bis}, ${anfang ?? null}, ${ende ?? null}, ${umsaetze.length}, 0,
        ${JSON.stringify(warnungen)}::text::jsonb) returning id`;
    for (const [tag, betrag] of umsaetze)
      await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
        values (${konto}, ${zeile!.id}, ${tag}, ${betrag}, 'EUR', 'Kundin A', '', ${crypto.randomUUID()})`;
    return zeile!.id;
  }

  /** Auszug mit Endsaldo 5.000,00 € zum 14.12. */
  const mitStand = () => importieren({ von: "2026-12-01", bis: "2026-12-14", anfang: 480_000, ende: 500_000, umsaetze: [["2026-12-14", 20_000]] });

  const stand = async () => {
    const [a] = await bank.listAccounts();
    return { stand: bankkontoStand(a!), bank: a!.letzterBankstand };
  };

  it("bleibt nach einem leeren Import ohne Endsaldo stehen, auch in der Liquidität", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-15" });
    expect(await stand()).toEqual({ stand: 500_000, bank: { stand: 500_000, vom: "2026-12-14", danach: "nichts" } });
    expect(await liquiditaet.kontostaende("2026-12-15")).toMatchObject({
      bestand: 500_000,
      bekannt: true,
      konten: [{ stand: 500_000, datum: "2026-12-15", alt: false, bankstand: { vom: "2026-12-14", danach: "nichts" } }],
    });
  });

  it("rechnet die Umsätze danach ein, auch einen späten vom selben Tag, aber keine bestätigte Dublette", async () => {
    await mitStand();
    await importieren({
      von: "2026-12-14",
      bis: "2026-12-16",
      umsaetze: [
        ["2026-12-14", -1_000],
        ["2026-12-15", -2_500],
        ["2026-12-16", 700],
      ],
    });
    // 500.000 − 1.000 − 2.500 + 700; die 20.000 vom 14.12. stecken schon im Endsaldo
    expect(await stand()).toEqual({ stand: 497_200, bank: { stand: 497_200, vom: "2026-12-14", danach: "eingerechnet" } });

    const { markiereManuelleDublette } = await import("./duplicate-review.ts");
    await importieren({ von: "2026-12-16", bis: "2026-12-17", umsaetze: [["2026-12-16", 700]] });
    expect((await stand()).stand).toBe(497_900);
    const [original, dublette] = await sql<{ id: string }[]>`select id from bank_transactions where amount = 700 order by created_at`;
    await markiereManuelleDublette(actor, { transactionId: dublette!.id, originalId: original!.id, requestId: crypto.randomUUID() });
    expect((await stand()).stand).toBe(497_200);
  });

  it("nimmt einen älteren Auszug, der später dazukommt, nicht als neuen Umsatz", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-15", umsaetze: [["2026-12-15", -2_500]] });
    await importieren({ von: "2026-11-01", bis: "2026-11-30", umsaetze: [["2026-11-15", 9_900]] });
    expect((await stand()).stand).toBe(497_500);
  });

  it("rechnet nach einer Lücke nicht weiter und zeigt den Stand mit seinem Tag", async () => {
    await mitStand();
    await importieren({ von: "2026-12-20", bis: "2026-12-22", umsaetze: [["2026-12-21", -2_500]] });
    expect(await stand()).toEqual({ stand: 500_000, bank: { stand: 500_000, vom: "2026-12-14", danach: "luecke" } });
    // Die Liquidität nennt den Tag, von dem der Stand wirklich ist
    expect((await liquiditaet.kontostaende("2026-12-22")).konten[0]).toMatchObject({ stand: 500_000, datum: "2026-12-14", bankstand: { danach: "luecke" } });

    // Der fehlende Auszug schließt die Lücke
    await importieren({ von: "2026-12-15", bis: "2026-12-19", umsaetze: [["2026-12-17", 300]] });
    expect(await stand()).toEqual({ stand: 497_800, bank: { stand: 497_800, vom: "2026-12-14", danach: "eingerechnet" } });
  });

  it("schließt an, wenn der Anfangssaldo zum letzten Endsaldo passt", async () => {
    await mitStand();
    await importieren({ von: "2026-12-20", bis: "2026-12-22", anfang: 500_000, umsaetze: [["2026-12-21", -2_500]] });
    expect((await stand()).bank).toEqual({ stand: 497_500, vom: "2026-12-14", danach: "eingerechnet" });
  });

  it("rechnet mit einem gefilterten Export nicht weiter: Er enthält nur die Treffer einer Suche", async () => {
    await mitStand();
    await importieren({
      von: "2026-12-14",
      bis: "2026-12-16",
      umsaetze: [["2026-12-16", -2_500]],
      format: "ing-csv",
      warnungen: [`${GEFILTERTER_EXPORT} (Suche „Miete“): Haben übernimmt nur diese Umsätze und keine Salden.`],
    });
    expect((await stand()).bank).toEqual({ stand: 500_000, vom: "2026-12-14", danach: "luecke" });
  });

  it("rechnet mit einem Abruf nicht weiter, der noch nicht vollständig ist", async () => {
    await mitStand();
    const teil = await importieren({ von: "2026-12-14", bis: "2026-12-16", umsaetze: [["2026-12-16", -2_500]], format: "importvertrag-v1" });
    const [quelle] = await sql<{ id: string }[]>`insert into import_sources (bank_account_id, provider, external_account_id, account_kind)
      values (${konto}, 'beispiel', 'konto-1', 'bank') returning id`;
    const [lieferung] = await sql<{ id: string }[]>`insert into import_batches
        (source_id, idempotency_key, fetch_id, part_index, part_last, coverage_from, coverage_to, blocking, fingerprint, bank_import_id, checkpoint, complete)
      values (${quelle!.id}, 'l1', 'a1', 0, false, '2026-12-14', '2026-12-16', 0, 'f', ${teil}, null, false) returning id`;
    expect((await stand()).bank).toEqual({ stand: 500_000, vom: "2026-12-14", danach: "luecke" });
    expect(lieferung).toBeDefined();
  });

  it("zählt Umsätze von Hand nach dem letzten Auszug mit; sie lassen keine Lücke", async () => {
    await mitStand();
    const { umsatzEintragen } = await import("./von-hand.ts");
    const eintrag = { id: crypto.randomUUID(), bankAccountId: konto, bookingDate: "2026-12-18", amount: -4_990, counterpartyName: "Büromarkt Nord" };
    await umsatzEintragen(actor, eintrag);
    expect(await stand()).toEqual({ stand: 495_010, bank: { stand: 495_010, vom: "2026-12-14", danach: "eingerechnet" } });
  });

  it("weicht einem neueren Endsaldo", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-15", umsaetze: [["2026-12-15", -2_500]] });
    await importieren({ von: "2026-12-16", bis: "2026-12-17", anfang: 497_500, ende: 497_600, umsaetze: [["2026-12-17", 100]] });
    expect(await stand()).toEqual({ stand: 497_600, bank: null });
    expect((await liquiditaet.kontostaende("2026-12-17")).konten[0]).toMatchObject({ stand: 497_600, datum: "2026-12-17", bankstand: null });
  });

  it("ohne jeden Endsaldo bleibt es beim Anfangsbestand", async () => {
    await importieren({ von: "2026-12-01", bis: "2026-12-14", umsaetze: [["2026-12-14", 20_000]] });
    expect(await stand()).toEqual({ stand: null, bank: null });
    await bank.updateAccount(actor, { id: konto, name: "Girokonto", anfangsbestand: { stichtag: "2026-11-30", betrag: 100_000 } });
    expect(await stand()).toEqual({ stand: 120_000, bank: null });
  });

  it("hält den Anfangsbestand gesperrt, sobald es einen Endsaldo gibt", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-15" });
    expect((await bank.listAccounts())[0]).toMatchObject({ anfangsbestandMoeglich: false, providerBalance: null });
  });
});
