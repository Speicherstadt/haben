import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("ELSTER-Auftrag: Sperrverlust während des Anlegens (Postgres)", () => {
  let sql: postgres.Sql;
  let auftrag: typeof import("./auftrag.ts");
  let gateway: typeof import("./elster-gateway.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    auftrag = await import("./auftrag.ts");
    gateway = await import("./elster-gateway.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("behält laufende Arbeit registriert, wenn die Sperrverbindung vor dem INSERT-Abschluss verloren geht", async () => {
    // Die zusätzliche Sperre hält nur das INSERT offen; sie ersetzt keinen Anwendungscode.
    await sql.unsafe(`create function review_insert_warten() returns trigger language plpgsql as $$
      begin perform pg_advisory_xact_lock(1300, 2); return new; end $$`);
    await sql.unsafe(`create trigger review_insert_warten before insert on elster_jobs
      for each row execute function review_insert_warten()`);
    const blocker = await sql.reserve();
    await blocker`select pg_advisory_lock(1300, 2)`;
    let freigeben!: () => void;
    let gestartet!: () => void;
    const warten = new Promise<void>((resolve) => (freigeben = resolve));
    const laeuft = new Promise<void>((resolve) => (gestartet = resolve));
    let senden = 0;
    const options = { schluessel: "nachricht.insert-verbindungsverlust", vorgang: "send" as const, actor: "test-user" };
    let ersteId: string | undefined;
    const weitere: string[] = [];
    try {
      const start = auftrag
        .starteAuftrag({
          ...options,
          arbeit: () =>
            gateway.underSendLock(options.schluessel, "send", async () => {
              gestartet();
              await warten;
              senden++;
              return { ok: true };
            }),
        })
        .then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        );
      await expect
        .poll(async () => {
          const rows = await sql`select pid from pg_locks where locktype = 'advisory'
          and database = (select oid from pg_database where datname = current_database())
          and classid = 1300 and objid = 2 and not granted`;
          return rows.length;
        })
        .toBe(1);
      // Die Auftragssperre ist die einzige einteilige Advisory-Sperre. Das INSERT bleibt unberührt.
      const beendet = await sql`select pg_terminate_backend(pid) as beendet from pg_locks
        where locktype = 'advisory' and granted and objsubid = 1
          and database = (select oid from pg_database where datname = current_database())`;
      expect(beendet).toEqual([{ beendet: true }]);
      await start;
      await blocker`select pg_advisory_unlock(1300, 2)`;
      await laeuft;
      const [row] = await sql`select id from elster_jobs`;
      ersteId = row!.id;
      // Auch bei frühem Verbindungsverlust läuft dieselbe Arbeit noch. Aufräumen darf sie nicht freigeben.
      const geschlossen = await auftrag.verwaisteAbschliessen();
      for (let i = 0; i < 2; i++) {
        try {
          const neu = await auftrag.starteAuftrag({
            ...options,
            arbeit: () =>
              gateway.underSendLock(options.schluessel, "send", async () => {
                senden++;
                return { ok: true };
              }),
          });
          weitere.push(neu.auftrag);
        } catch (error) {
          expect((error as Error).message).toContain("Ob ELSTER die Daten erhalten hat, ist unbekannt");
        }
      }
      freigeben();
      for (const id of [ersteId!, ...weitere]) {
        await expect.poll(async () => (await auftrag.auftragStand(id)).status).not.toBe("laeuft");
      }
      expect({ geschlossen, senden }).toEqual({ geschlossen: 0, senden: 1 });
    } finally {
      freigeben();
      await blocker`select pg_advisory_unlock_all()`;
      blocker.release();
      if (ersteId) await expect.poll(async () => (await auftrag.auftragStand(ersteId!)).status).not.toBe("laeuft");
      await sql.unsafe("drop trigger review_insert_warten on elster_jobs; drop function review_insert_warten()");
    }
  });
});
