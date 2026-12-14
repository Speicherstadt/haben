import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("ELSTER-Auftrag bei Verlust der Sperrverbindung (Postgres)", () => {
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

  async function ende(id: string) {
    await expect.poll(async () => (await auftrag.auftragStand(id)).status).not.toBe("laeuft");
  }

  it("startet nach Verlust nur der Sperrverbindung keine zweite noch laufende Übermittlung", async () => {
    let freigeben!: () => void;
    let ersteArbeitFertig!: () => void;
    let ersteArbeitGestartet!: () => void;
    const warten = new Promise<void>((resolve) => (freigeben = resolve));
    const ersteFertig = new Promise<void>((resolve) => (ersteArbeitFertig = resolve));
    const ersteGestartet = new Promise<void>((resolve) => (ersteArbeitGestartet = resolve));
    let uebermittlungen = 0;
    const options = { schluessel: "nachricht.verbindungsverlust", vorgang: "send" as const, actor: "test-user" };
    const erster = await auftrag.starteAuftrag({
      ...options,
      arbeit: () =>
        gateway.underSendLock("haben.nachricht.verbindungsverlust", "send", async () => {
          ersteArbeitGestartet();
          await warten;
          uebermittlungen++;
          ersteArbeitFertig();
          return { ok: true };
        }),
    });
    try {
      await ersteGestartet;
      // Nur die Sperrverbindung dieses Auftrags unterbrechen. App und ERiC-Arbeit leben weiter.
      const beendet = await sql`
        select pg_terminate_backend(pid) as beendet from pg_locks
        where locktype = 'advisory' and granted
          and database = (select oid from pg_database where datname = current_database())
          and classid::bigint = case when hashtext(${`haben.elster-auftrag.${erster.auftrag}`}) < 0 then 4294967295 else 0 end
          and objid::bigint = (hashtext(${`haben.elster-auftrag.${erster.auftrag}`})::bigint & 4294967295)
      `;
      expect(beendet).toEqual([{ beendet: true }]);
      await auftrag.auftragStand(erster.auftrag);
      const weitere = [];
      for (let i = 0; i < 2; i++) {
        try {
          weitere.push(
            await auftrag.starteAuftrag({
              ...options,
              arbeit: () =>
                gateway.underSendLock("haben.nachricht.verbindungsverlust", "send", async () => {
                  uebermittlungen++;
                  return { ok: true };
                }),
            }),
          );
        } catch (error) {
          // Ein Hinweis auf unklaren Ausgang darf den nächsten Versuch nicht zum Doppelstart machen.
          expect((error as Error).message).toContain("Ob ELSTER die Daten erhalten hat, ist unbekannt");
        }
      }
      freigeben();
      await ersteFertig;
      for (const weiterer of weitere) await ende(weiterer.auftrag);
      // Der ursprüngliche Worker konnte noch senden: die erneute Freigabe darf keine Doppelübermittlung erlauben.
      expect(uebermittlungen).toBe(1);
    } finally {
      freigeben();
      await ersteFertig;
      await ende(erster.auftrag);
    }
  });
});
