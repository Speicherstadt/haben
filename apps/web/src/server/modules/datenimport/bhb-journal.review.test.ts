import { EventEmitter, once } from "node:events";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { bhbExport } from "./bhb-testexport.ts";

const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("BuchhaltungsButler: Grenzen beim Buchen (Postgres)", () => {
  let sql: postgres.Sql;
  let bhb: typeof import("./bhb-journal.ts");
  let runDatevImport: typeof import("./datev-buchen.ts").runDatevImport;
  let datevPaket: typeof import("./datev-paket.ts").datevPaket;
  let archiv: typeof import("../archiv/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    bhb = await import("./bhb-journal.ts");
    ({ runDatevImport } = await import("./datev-buchen.ts"));
    ({ datevPaket } = await import("./datev-paket.ts"));
    archiv = await import("../archiv/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
      await tx`truncate company, journal_entries, external_imports, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, vat_returns cascade`;
      await tx`set local session_replication_role = origin`;
    });
    await sql`insert into company (id, name, rechtsform, kontenrahmen, versteuerung, bundesland) values (1, 'Nordlicht', 'gmbh', 'SKR03', 'soll', 'HB')`;
  });

  it("bucht nicht in einen Monat, dessen Meldung gerade festgeschrieben wird", async () => {
    const { paket } = datevPaket(archiv.bbStapel(bhbExport("SKR03")), bhb.BHB_QUELLE, {}, "SKR03");
    const gemeldet = new EventEmitter();
    const festgeschrieben = once(gemeldet, "festschreiben");
    const angelegt = once(gemeldet, "angelegt");
    const meldung = sql.begin(async (tx) => {
      await tx`insert into vat_returns (year, month, status, source, sent_at, locked_at) values (2024, 3, 'sent', 'manuell', now(), now())`;
      gemeldet.emit("angelegt");
      await festgeschrieben;
    });
    await angelegt;
    const lauf = runDatevImport(actor, paket).then(
      () => "gebucht",
      (error: Error) => error.message,
    );
    // Bis der Import auf die Sperre der Meldung wartet
    await expect.poll(async () => (await sql`select 1 from pg_locks where locktype = 'advisory' and not granted`).length, { timeout: 10_000 }).toBe(1);
    gemeldet.emit("festschreiben");
    await meldung;
    expect(await lauf).toMatch(/schon gemeldet oder abgeschlossen: März 2024/);
    expect((await sql`select count(*)::int as n from journal_entries`)[0]!.n).toBe(0);
  });
});
