import { expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const paypalCsv = new TextEncoder().encode(
  [
    "Date,Name,Type,Status,Currency,Gross,Fee,Net,Transaction ID",
    "2026-10-06,Testshop,General Authorization,Completed,EUR,-42.00,0.00,-42.00,MEMO-42",
    "2026-10-06,Testshop,Express Checkout Payment,Completed,EUR,-42.00,0.00,-42.00,ZAHLUNG-42",
  ].join("\n"),
);

it.skipIf(!testDatabaseUrl)(
  "lässt die Autorisierung einer Zahlung aus derselben PayPal-Datei als Dublette klären",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { manuelleDublettenOriginale, markiereManuelleDublette } = await import("./duplicate-review.ts");
      const actor = "test-user";
      const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      await expect(bank.importStatement(actor, { bytes: paypalCsv, filename: "paypal-alt.csv" }, konto.id)).resolves.toMatchObject({ added: 2 });
      const [memo] = await sql<{ id: string; import_id: string }[]>`select id, import_id from bank_transactions where bank_reference = 'MEMO-42'`;
      const [zahlung] = await sql<{ id: string; import_id: string }[]>`select id, import_id from bank_transactions where bank_reference = 'ZAHLUNG-42'`;
      expect(memo!.import_id).toBe(zahlung!.import_id);
      expect((await bank.listAccounts()).find(({ id }) => id === konto.id)).toMatchObject({ openCount: 2, providerBalance: -8_400 });
      expect(await manuelleDublettenOriginale({ transactionId: memo!.id, suche: "Express" })).toEqual([
        expect.objectContaining({ id: zahlung!.id, amount: -4_200 }),
      ]);
      expect(await manuelleDublettenOriginale({ transactionId: memo!.id, suche: "Unbekannt" })).toEqual([]);

      const input = { transactionId: memo!.id, originalId: zahlung!.id, requestId: crypto.randomUUID() };
      await markiereManuelleDublette(actor, input);
      await markiereManuelleDublette(actor, input);
      expect((await bank.listAccounts()).find(({ id }) => id === konto.id)).toMatchObject({ openCount: 1, providerBalance: -4_200 });
      expect(await sql`select id from bank_transactions where bank_account_id = ${konto.id}`).toHaveLength(2);
      const detail = await bank.transactionDetail(memo!.id);
      expect(detail?.duplicateReviews).toEqual([
        expect.objectContaining({ decision: "duplicate", decisionId: input.requestId, originalId: zahlung!.id, sharedFetch: false }),
      ]);
      await bank.decideDuplicate(actor, { id: detail!.duplicateReviews[0]!.id, decision: "pending", decisionId: input.requestId });
      await markiereManuelleDublette(actor, input);
      expect((await bank.transactionDetail(memo!.id))?.duplicateReviews).toEqual([]);
      expect((await bank.listAccounts()).find(({ id }) => id === konto.id)).toMatchObject({ openCount: 2, providerBalance: -8_400 });

      // Nach einer Rücknahme ist auch die bisherige Dublette als Original wählbar.
      expect(await manuelleDublettenOriginale({ transactionId: zahlung!.id, suche: "Authorization" })).toEqual([expect.objectContaining({ id: memo!.id })]);
      const umgekehrt = { transactionId: zahlung!.id, originalId: memo!.id, requestId: crypto.randomUUID() };
      await markiereManuelleDublette(actor, umgekehrt);
      await markiereManuelleDublette(actor, input);
      expect((await bank.transactionDetail(memo!.id))?.duplicateReviews).toEqual([]);
      expect((await bank.transactionDetail(zahlung!.id))?.duplicateReviews).toEqual([
        expect.objectContaining({ decision: "duplicate", decisionId: umgekehrt.requestId, originalId: memo!.id }),
      ]);
    } finally {
      await sql.end();
    }
  },
  30_000,
);

it.skipIf(!testDatabaseUrl)(
  "bietet bereits ausgezahlte Store-Erlöse nicht als Original an",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { manuelleDublettenOriginale, markiereManuelleDublette } = await import("./duplicate-review.ts");
      const { userMessage } = await import("../../errors.ts");
      const actor = "test-user";
      const konto = await bank.createProviderAccount(actor, { name: "Google Play", provider: "googleplay" });
      const [report, weiterer] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto.id}, 'monthly.csv', repeat('a',64), 'googleplay-earnings', 1, 0),
             (${konto.id}, 'monthly-2.csv', repeat('b',64), 'googleplay-earnings', 1, 0) returning id`;
      const [offen, ausgezahlt, auszahlung] = await sql<{ id: string }[]>`insert into bank_transactions
      (bank_account_id, import_id, booking_date, amount, purpose, dedup_hash, bank_reference)
      values (${konto.id}, ${weiterer!.id}, '2026-10-06', 4200, 'Erlös', 'a', 'NEU'),
             (${konto.id}, ${report!.id}, '2026-10-06', 4200, 'Erlös', 'b', 'COVERED'),
             (${konto.id}, ${report!.id}, '2026-10-07', -4200, 'Auszahlung', 'c', 'AUSZAHLUNG') returning id`;
      await sql`insert into store_payouts (store, bank_transaction_id, payout_transaction_id, covered)
      values ('googleplay', ${offen!.id}, ${auszahlung!.id}, ARRAY['COVERED'])`;
      expect(await manuelleDublettenOriginale({ transactionId: offen!.id, suche: "Erlös" })).toEqual([]);
      const fehler = await markiereManuelleDublette(actor, { transactionId: offen!.id, originalId: ausgezahlt!.id, requestId: crypto.randomUUID() }).catch(
        userMessage,
      );
      expect(fehler).toMatch(/bereits übernommenen Store-Auszahlung/);
    } finally {
      await sql.end();
    }
  },
  30_000,
);

it.skipIf(!testDatabaseUrl)(
  "schützt zwei gemeinsam abgerufene PayPal-Umsätze vor der manuellen Bestätigung",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { manuelleDublettenOriginale, markiereManuelleDublette } = await import("./duplicate-review.ts");
      const { userMessage } = await import("../../errors.ts");
      const actor = "test-user";
      const { id: konto } = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      const [abruf] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto}, 'PayPal Transaction Search', repeat('a', 64), 'paypal-api', 2, 0) returning id`;
      const [erster, zweiter] = await sql<
        { id: string }[]
      >`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, purpose, dedup_hash)
      values (${konto}, ${abruf!.id}, '2026-10-06', -4200, 'Zahlung 1', 'a'), (${konto}, ${abruf!.id}, '2026-10-06', -4200, 'Zahlung 2', 'b') returning id`;
      expect(await manuelleDublettenOriginale({ transactionId: erster!.id, suche: "" })).toEqual([]);
      const fehler = await markiereManuelleDublette(actor, { transactionId: erster!.id, originalId: zweiter!.id, requestId: crypto.randomUUID() }).catch(
        userMessage,
      );
      expect(fehler).toMatch(/gesperrte gemeinsame Herkunft/);
      expect(await sql`select id from bank_duplicate_reviews where transaction_id = ${erster!.id}`).toEqual([]);
      expect((await bank.listAccounts()).find(({ id }) => id === konto)).toMatchObject({ openCount: 2, providerBalance: -8_400 });
    } finally {
      await sql.end();
    }
  },
  30_000,
);

it.skipIf(!testDatabaseUrl)(
  "schließt bereits zugeordnete Umsätze als Dublette und als Original aus",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { manuelleDublettenOriginale, markiereManuelleDublette } = await import("./duplicate-review.ts");
      const { userMessage } = await import("../../errors.ts");
      const actor = "test-user";
      await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
        values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'SKR03', 'ist')`;
      const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      await bank.importStatement(actor, { bytes: paypalCsv, filename: "paypal-alt.csv" }, konto.id);
      const [memo] = await sql<{ id: string }[]>`select id from bank_transactions where bank_reference = 'MEMO-42'`;
      const [zahlung] = await sql<{ id: string }[]>`select id from bank_transactions where bank_reference = 'ZAHLUNG-42'`;

      await bank.allocate(actor, { transactionId: zahlung!.id, kind: "privat", amount: -4_200 });

      expect(await manuelleDublettenOriginale({ transactionId: memo!.id, suche: "" })).toEqual([]);
      expect(await manuelleDublettenOriginale({ transactionId: zahlung!.id, suche: "" })).toEqual([]);
      const alsOriginal = await markiereManuelleDublette(actor, {
        transactionId: memo!.id,
        originalId: zahlung!.id,
        requestId: crypto.randomUUID(),
      }).catch(userMessage);
      expect(alsOriginal).toMatch(/Erst die Zuordnung aufheben/);
      const alsDublette = await markiereManuelleDublette(actor, {
        transactionId: zahlung!.id,
        originalId: memo!.id,
        requestId: crypto.randomUUID(),
      }).catch(userMessage);
      expect(alsDublette).toMatch(/Erst die Zuordnung aufheben/);
    } finally {
      await sql.end();
    }
  },
  30_000,
);

it.skipIf(!testDatabaseUrl)(
  "unterscheidet bei Amazon-Abrechnungen zwischen Dateiimport, API-Abruf und Altbestand ohne Nachweis",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { manuelleDublettenOriginale, markiereManuelleDublette } = await import("./duplicate-review.ts");
      const { userMessage } = await import("../../errors.ts");
      const actor = "test-user";
      const { id: konto } = await bank.createProviderAccount(actor, { name: "Amazon DE", provider: "amazon", marketplace: "Amazon.de" });
      const legeImportAn = async (name: string, hash: string, quelle?: "datei" | "api") => {
        const [imp] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
          values (${konto}, ${name}, repeat(${hash}, 64), 'amazon-settlement', 2, 0) returning id`;
        if (quelle) {
          await sql`insert into amazon_settlement_reports (report_id, settlement_id, marketplace, currency, period_from, period_to, ergebnis, bank_account_id, bank_import_id, quelle)
            values (${quelle === "api" ? `REP-${hash}` : null}, ${`SET-${hash}`}, 'Amazon.de', 'EUR', '2026-10-01', '2026-10-15', 'uebernommen', ${konto}, ${imp!.id}, ${quelle})`;
        }
        return sql<{ id: string }[]>`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, purpose, dedup_hash)
          values (${konto}, ${imp!.id}, '2026-10-06', -4200, ${`${name} A`}, ${`${hash}1`}),
                 (${konto}, ${imp!.id}, '2026-10-06', -4200, ${`${name} B`}, ${`${hash}2`}) returning id`;
      };

      const [dateiA, dateiB] = await legeImportAn("datei.tsv", "d", "datei");
      const [apiA, apiB] = await legeImportAn("api.tsv", "a", "api");
      const [altA, altB] = await legeImportAn("alt.tsv", "x");

      expect(await manuelleDublettenOriginale({ transactionId: dateiA!.id, suche: "datei.tsv B" })).toEqual([expect.objectContaining({ id: dateiB!.id })]);
      await markiereManuelleDublette(actor, { transactionId: dateiA!.id, originalId: dateiB!.id, requestId: crypto.randomUUID() });

      expect(await manuelleDublettenOriginale({ transactionId: apiA!.id, suche: "api.tsv B" })).toEqual([]);
      expect(
        await markiereManuelleDublette(actor, { transactionId: apiA!.id, originalId: apiB!.id, requestId: crypto.randomUUID() }).catch(userMessage),
      ).toMatch(/gesperrte gemeinsame Herkunft/);

      expect(await manuelleDublettenOriginale({ transactionId: altA!.id, suche: "alt.tsv B" })).toEqual([]);
      expect(
        await markiereManuelleDublette(actor, { transactionId: altA!.id, originalId: altB!.id, requestId: crypto.randomUUID() }).catch(userMessage),
      ).toMatch(/gesperrte gemeinsame Herkunft/);
    } finally {
      await sql.end();
    }
  },
  30_000,
);
