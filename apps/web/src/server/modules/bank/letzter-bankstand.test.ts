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
  /** Zeitpunkt des Imports, sonst jetzt */
  am?: string;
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

  async function importieren({ von, bis, anfang, ende, umsaetze = [], format = "camt053", warnungen = [], am }: Import): Promise<string> {
    const zeitpunkt = sql`coalesce(${am ?? null}::timestamptz, now())`;
    const [zeile] = await sql<{ id: string }[]>`insert into bank_imports
        (bank_account_id, filename, sha256, format, period_from, period_to, opening_balance, closing_balance, added, skipped, warnings, created_at)
      values (${konto}, 'auszug', ${crypto.randomUUID()}, ${format}, ${von}, ${bis}, ${anfang ?? null}, ${ende ?? null}, ${umsaetze.length}, 0,
        ${JSON.stringify(warnungen)}::text::jsonb, ${zeitpunkt}) returning id`;
    for (const [tag, betrag] of umsaetze)
      await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash, created_at)
        values (${konto}, ${zeile!.id}, ${tag}, ${betrag}, 'EUR', 'Kundin A', '', ${crypto.randomUUID()}, ${zeitpunkt})`;
    return zeile!.id;
  }

  /** Auszug mit Endsaldo 5.000,00 € zum 14.12. */
  const mitStand = () => importieren({ von: "2026-12-01", bis: "2026-12-14", anfang: 480_000, ende: 500_000, umsaetze: [["2026-12-14", 20_000]] });

  /** Lieferung einer Quelle zum Import; `checkpoint` ist der Tag, bis zu dem sie vollständig ist */
  async function lieferung(importId: string, provider: string, { von, bis, checkpoint }: { von: string; bis: string; checkpoint: string | null }) {
    const [quelle] = await sql<{ id: string }[]>`insert into import_sources (bank_account_id, provider, external_account_id, account_kind)
      values (${konto}, ${provider}, 'konto-1', 'bank') returning id`;
    await sql`insert into import_batches
        (source_id, idempotency_key, fetch_id, part_index, part_last, coverage_from, coverage_to, blocking, fingerprint, bank_import_id, checkpoint, complete)
      values (${quelle!.id}, 'l1', 'a1', 0, true, ${von}, ${bis}, 1, 'f', ${importId}, ${checkpoint}, false)`;
  }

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

  it("rechnet die Umsätze danach ein, auch einen späten vom selben Tag, aber keine Dublette", async () => {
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

    await importieren({ von: "2026-12-16", bis: "2026-12-17", umsaetze: [["2026-12-16", 700]] });
    expect((await stand()).stand).toBe(497_900);
    const [original, zweiter] = await sql<{ id: string }[]>`select id from bank_transactions where amount = 700 order by created_at`;
    // Ein offener Verdacht zählt erst, wenn ihn jemand als eigenen Umsatz bestätigt
    const { decideDuplicate, markiereManuelleDublette } = await import("./duplicate-review.ts");
    const [verdacht] = await sql<{ id: string }[]>`insert into bank_duplicate_reviews (transaction_id, original_transaction_id)
      values (${zweiter!.id}, ${original!.id}) returning id`;
    expect((await stand()).stand).toBe(497_200);
    await decideDuplicate(actor, { id: verdacht!.id, decision: "distinct", requestId: crypto.randomUUID() });
    expect((await stand()).stand).toBe(497_900);

    await importieren({ von: "2026-12-17", bis: "2026-12-18", umsaetze: [["2026-12-17", -300]] });
    const dritter = await importieren({ von: "2026-12-17", bis: "2026-12-18", umsaetze: [["2026-12-17", -300]] });
    expect((await stand()).stand).toBe(497_300);
    const paar = await sql<{ id: string; import_id: string }[]>`select id, import_id from bank_transactions where amount = -300`;
    const [dublette, erster] = paar.toSorted((x) => (x.import_id === dritter ? -1 : 1));
    await markiereManuelleDublette(actor, { transactionId: dublette!.id, originalId: erster!.id, requestId: crypto.randomUUID() });
    expect((await stand()).stand).toBe(497_600);
  });

  it("zählt einen Umsatz nicht, der unter anderem Datum schon im Endsaldo steckt, auch wenn der ältere den Dublettenvermerk trägt", async () => {
    await mitStand();
    // Die Bank nennt die 200,00 € vom 14.12. beim nächsten Abruf mit dem 15.12.
    await importieren({ von: "2026-12-14", bis: "2026-12-16", umsaetze: [["2026-12-15", 20_000]] });
    expect((await stand()).stand).toBe(520_000);
    const [alt, neu] = await sql<{ id: string }[]>`select id from bank_transactions where amount = 20000 order by booking_date`;
    const [verdacht] = await sql<{ id: string }[]>`insert into bank_duplicate_reviews (transaction_id, original_transaction_id)
      values (${alt!.id}, ${neu!.id}) returning id`;
    expect((await stand()).stand).toBe(500_000);
    const { decideDuplicate } = await import("./duplicate-review.ts");
    await decideDuplicate(actor, { id: verdacht!.id, decision: "duplicate", requestId: crypto.randomUUID() });
    expect((await stand()).stand).toBe(500_000);
  });

  it("zählt einen eigenen Umsatz mit, der neben einem gleichen im Endsaldo steht", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-16", umsaetze: [["2026-12-15", 20_000]] });
    const [alt, neu] = await sql<{ id: string }[]>`select id from bank_transactions where amount = 20000 order by booking_date`;
    const [verdacht] = await sql<{ id: string }[]>`insert into bank_duplicate_reviews (transaction_id, original_transaction_id)
      values (${alt!.id}, ${neu!.id}) returning id`;
    const { decideDuplicate } = await import("./duplicate-review.ts");
    await decideDuplicate(actor, { id: verdacht!.id, decision: "distinct", requestId: crypto.randomUUID() });
    expect((await stand()).stand).toBe(520_000);
  });

  it("nimmt den jüngsten Endsaldo nach seinem Tag, nicht nach dem Ende eines noch laufenden Zeitraums", async () => {
    await importieren({ von: "2026-11-01", bis: "2026-11-30", ende: 400_000, umsaetze: [["2026-11-09", 100]], am: "2026-11-10T10:00:00Z" });
    await importieren({ von: "2026-11-10", bis: "2026-11-20", ende: 500_000, umsaetze: [["2026-11-18", 100_000]], am: "2026-11-20T10:00:00Z" });
    await importieren({ von: "2026-11-20", bis: "2026-12-01", umsaetze: [["2026-11-25", -2_500]], am: "2026-12-01T10:00:00Z" });
    expect(await stand()).toMatchObject({ stand: 497_500, bank: { vom: "2026-11-20", danach: "eingerechnet" } });
  });

  it("nennt als Tag des Stands höchstens den Tag des Imports, auch wenn die Datei einen laufenden Zeitraum nennt", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-31", umsaetze: [["2026-12-15", -2_500]], am: "2026-12-16T10:00:00Z" });
    expect((await liquiditaet.kontostaende("2026-12-28")).konten[0]).toMatchObject({ stand: 497_500, datum: "2026-12-16" });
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

  it.each([null, "2026-12-15"])("rechnet mit einer Lieferung nicht weiter, in der Umsätze fehlen (vollständig bis %s)", async (checkpoint) => {
    await mitStand();
    const zeitraum = { von: "2026-12-14", bis: "2026-12-16" };
    const teil = await importieren({ ...zeitraum, umsaetze: [["2026-12-16", -2_500]], format: "importvertrag-v1" });
    await lieferung(teil, "beispiel", { ...zeitraum, checkpoint });
    expect((await stand()).bank).toEqual({ stand: 500_000, vom: "2026-12-14", danach: "luecke" });
  });

  it.each([
    ["enablebanking", null],
    ["enablebanking", "2026-12-15"],
    ["vivid", "2026-12-15"],
  ])("ein vorgemerkter Umsatz über %s ist keine Lücke (vollständig bis %s)", async (format, checkpoint) => {
    await mitStand();
    const zeitraum = { von: "2026-12-08", bis: "2026-12-16" };
    const abruf = await importieren({ ...zeitraum, umsaetze: [["2026-12-16", -2_500]], format });
    await lieferung(abruf, format, { ...zeitraum, checkpoint });
    expect((await stand()).bank).toEqual({ stand: 497_500, vom: "2026-12-14", danach: "eingerechnet" });
  });

  it("eine abgelehnte Lieferung ist keine Lücke", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-15", umsaetze: [["2026-12-15", -2_500]] });
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto}, 'lieferung', ${crypto.randomUUID()}, 'importvertrag-v1', 0, 0)`;
    expect((await stand()).bank).toEqual({ stand: 497_500, vom: "2026-12-14", danach: "eingerechnet" });
  });

  it("zählt Umsätze bis zum Tag des Endsaldos aus einer Datei in anderem Format nicht noch einmal", async () => {
    await mitStand();
    await importieren({
      von: "2026-12-14",
      bis: "2026-12-16",
      umsaetze: [
        ["2026-12-14", 20_000],
        ["2026-12-15", -2_500],
      ],
      format: "n26-csv",
    });
    expect((await stand()).bank).toEqual({ stand: 497_500, vom: "2026-12-14", danach: "eingerechnet" });
  });

  it("von zwei Endsalden desselben Tages gilt der spätere Abruf", async () => {
    const tag = { von: "2026-12-07", bis: "2026-12-14", format: "fints" };
    await importieren({ ...tag, ende: 500_000, am: "2026-12-14T05:00:00Z" });
    await importieren({ ...tag, ende: 480_000, umsaetze: [["2026-12-14", -20_000]], am: "2026-12-14T17:00:00Z" });
    await importieren({ von: "2026-12-08", bis: "2026-12-15", format: "fints", am: "2026-12-15T05:00:00Z" });
    expect((await stand()).bank).toEqual({ stand: 480_000, vom: "2026-12-14", danach: "nichts" });
  });

  it("ein Zeitraum bis nach dem Tag des Imports ist keine Lücke", async () => {
    await importieren({ von: "2026-12-01", bis: "2026-12-14", ende: 500_000, am: "2026-12-14T10:00:00Z" });
    await importieren({ von: "2026-12-14", bis: "2026-12-31", umsaetze: [["2026-12-15", -2_500]], format: "ing-csv", am: "2026-12-16T10:00:00Z" });
    expect((await stand()).bank).toEqual({ stand: 497_500, vom: "2026-12-14", danach: "eingerechnet" });
  });

  it("ein Endsaldo gilt höchstens bis zum Tag seines Imports, auch wenn die Datei einen längeren Zeitraum nennt", async () => {
    await importieren({
      von: "2026-11-01",
      bis: "2026-11-30",
      ende: 500_000,
      umsaetze: [["2026-11-09", 20_000]],
      format: "ing-csv",
      am: "2026-11-10T10:00:00Z",
    });
    await importieren({ von: "2026-12-01", bis: "2026-12-05", umsaetze: [["2026-12-03", -2_500]], format: "ing-csv", am: "2026-12-05T10:00:00Z" });
    // 11.11. bis 30.11. fehlt
    expect((await stand()).bank).toEqual({ stand: 500_000, vom: "2026-11-10", danach: "luecke" });
    await importieren({ von: "2026-11-11", bis: "2026-11-30", umsaetze: [["2026-11-20", -1_000]], format: "ing-csv", am: "2026-12-06T10:00:00Z" });
    expect((await stand()).bank).toEqual({ stand: 496_500, vom: "2026-11-10", danach: "eingerechnet" });
  });

  it("zählt einen Umsatz nicht doppelt, den die Datei vom Wochenende schon mit dem nächsten Werktag bucht", async () => {
    // Samstag, 12.12.: Der Endsaldo zum 14.12. enthält ihn
    await importieren({ von: "2026-12-07", bis: "2026-12-14", ende: 500_000, umsaetze: [["2026-12-14", -2_500]], am: "2026-12-12T10:00:00Z" });
    await importieren({ von: "2026-12-14", bis: "2026-12-15", am: "2026-12-15T10:00:00Z" });
    expect((await stand()).bank).toEqual({ stand: 500_000, vom: "2026-12-14", danach: "nichts" });
  });

  it("nimmt auch nach einer Lücke mit, was zum Tag des Endsaldos noch nachkam", async () => {
    await mitStand();
    await importieren({ von: "2026-12-14", bis: "2026-12-15", umsaetze: [["2026-12-14", -1_000]] });
    await importieren({ von: "2026-12-20", bis: "2026-12-22", umsaetze: [["2026-12-21", -2_500]] });
    expect((await stand()).bank).toEqual({ stand: 499_000, vom: "2026-12-14", danach: "luecke" });
  });

  it("zählt einen späten Umsatz mit, wenn der Abruf weiter reicht als der Tag seines Kontostands", async () => {
    // FinTS nennt den Stand vom 14.12., abgerufen ist bis 16.12.; den Umsatz vom 15.12. bringt erst der nächste Abruf
    await importieren({ von: "2026-12-07", bis: "2026-12-16", ende: 500_000, umsaetze: [["2026-12-14", 20_000]], format: "fints" });
    await importieren({ von: "2026-12-09", bis: "2026-12-17", umsaetze: [["2026-12-15", -2_500]], format: "fints" });
    expect((await stand()).stand).toBe(497_500);
  });

  it("zählt einen Umsatz zum nächsten Werktag mit, den der Kontostand desselben Abrufs noch nicht enthält (#3592)", async () => {
    const umsaetze: Import["umsaetze"] = [
      ["2026-12-11", 20_000],
      ["2026-12-14", -2_500],
    ];
    await importieren({ von: "2026-12-05", bis: "2026-12-12", ende: 500_000, umsaetze, format: "enablebanking" });
    await importieren({ von: "2026-12-07", bis: "2026-12-14", format: "enablebanking" });
    expect((await stand()).stand).toBe(497_500);
  });

  it("nimmt eine Datei ohne genannten Beginn nicht als anschließend: Vor ihrem ersten Umsatz kann ein Auszug fehlen", async () => {
    await mitStand();
    await importieren({ von: "2026-12-20", bis: "2026-12-22", umsaetze: [["2026-12-20", -2_500]], format: "n26-csv" });
    expect((await stand()).bank).toEqual({ stand: 500_000, vom: "2026-12-14", danach: "luecke" });
    await importieren({ von: "2026-12-15", bis: "2026-12-19", umsaetze: [["2026-12-15", 300]], format: "n26-csv" });
    expect((await stand()).stand).toBe(497_800);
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
