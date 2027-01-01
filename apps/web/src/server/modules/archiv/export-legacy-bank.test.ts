import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Welche Lieferungen im Jahresarchiv als von Haben geführter Zeitraum zählen (#2504): alle außer nachgeholten Bankgutschriften.
 * Das ganze Nachholen prüft bankgutschriften.test.ts (zahlungsdienstleister), Auszüge und Abrufe sevdesk-bankumsaetze.test.ts.
 */
describe.skipIf(!testDatabaseUrl)("Geführter Zeitraum im Jahresarchiv (Postgres)", () => {
  let sql: postgres.Sql;
  let legacyBankFile: typeof import("./export-legacy-bank.ts")["legacyBankFile"];
  let lieferung: { quelle: string; auszug: string };

  beforeAll(async () => {
    sql = await setupTestDb();
    ({ legacyBankFile } = await import("./export-legacy-bank.ts"));
    const [abruf] = await sql`insert into lexoffice_imports (source, status, progress) values ('sevdesk', 'fertig', '{}') returning id`;
    await sql`insert into legacy_bank_transactions (import_id, source, external_id, account_id, account_kind, currency, date, amount, status, purpose, raw)
      values (${abruf!.id}, 'sevdesk', '1', '77', 'paypal', 'EUR', '2025-10-15', -699, '100', 'Einkauf', '{}')`;
    const [konto] = await sql`insert into bank_accounts (name, purpose, provider) values ('PayPal', 'zahlungsdienstleister', 'paypal') returning id`;
    const [quelle] = await sql`insert into import_sources (provider, external_account_id, account_kind, bank_account_id, cutover_date)
      values ('paypal', 'BEISPIELHAENDLER1', 'psp', ${konto!.id}, '2025-10-01') returning id`;
    const [auszug] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to)
      values (${konto!.id}, 'abruf', ${"1".repeat(64)}, 'paypal-api', 1, 0, '2025-10-01', '2025-10-31') returning id`;
    lieferung = { quelle: quelle!.id, auszug: auszug!.id };
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it.each([
    { fall: "nachgeholte Bankgutschriften: ohne Stand, nichts offen", letzter: true, stand: null, offen: 0, archiviert: true },
    { fall: "Abruf mit Stand", letzter: true, stand: "2025-10-31", offen: 0, archiviert: false },
    { fall: "Abruf, der schon am ersten Tag etwas offen ließ", letzter: true, stand: null, offen: 1, archiviert: false },
    { fall: "erster Teil einer Lieferung in Teilen", letzter: false, stand: null, offen: 0, archiviert: false },
  ])("$fall", async ({ letzter, stand, offen, archiviert }) => {
    await leeren(sql)`truncate import_batches cascade`;
    await sql`insert into import_batches (source_id, idempotency_key, fetch_id, part_index, part_last, coverage_from, coverage_to, checkpoint, blocking,
        fingerprint, bank_import_id, complete)
      values (${lieferung.quelle}, 'l', 'l', 0, ${letzter}, '2025-10-01', '2025-10-31', ${stand}, ${offen}, 'l', ${lieferung.auszug}, false)`;
    expect((await legacyBankFile(2025)) !== null).toBe(archiviert);
  });
});
