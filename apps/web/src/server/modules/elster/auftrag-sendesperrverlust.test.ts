import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("ELSTER-Auftrag: Verlust der Gateway-Sendesperre (Postgres)", () => {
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

  it("startet nach Verlust der Gateway-Sperrverbindung keine zweite noch laufende Übermittlung", async () => {
    let freigeben!: () => void;
    let gestartet!: () => void;
    let fertig!: () => void;
    const warten = new Promise<void>((resolve) => (freigeben = resolve));
    const laeuft = new Promise<void>((resolve) => (gestartet = resolve));
    const ersteFertig = new Promise<void>((resolve) => (fertig = resolve));
    const options = { schluessel: "nachricht.gateway-verbindungsverlust", vorgang: "send" as const, actor: "test-user" };
    const sendeschluessel = "haben.nachricht.gateway-verbindungsverlust";
    let senden = 0;
    const weitere: string[] = [];
    const erster = await auftrag.starteAuftrag({
      ...options,
      arbeit: () =>
        gateway.underSendLock(sendeschluessel, "send", async () => {
          gestartet();
          await warten;
          senden++;
          fertig();
          return { ok: true };
        }),
    });
    try {
      await laeuft;
      // Nur die Gateway-Verbindung fällt aus; die Auftragsverbindung und die Übermittlung leben weiter.
      const beendet = await sql`select pg_terminate_backend(pid) as beendet from pg_locks
        where locktype = 'advisory' and granted and objsubid = 1
          and database = (select oid from pg_database where datname = current_database())
          and classid::bigint = case when hashtext(${sendeschluessel}) < 0 then 4294967295 else 0 end
          and objid::bigint = (hashtext(${sendeschluessel})::bigint & 4294967295)`;
      expect(beendet).toEqual([{ beendet: true }]);
      // Warten, bis die verlorene Verbindung serverseitig verarbeitet ist, ohne die Arbeit freizugeben.
      await expect
        .poll(async () => {
          const [row] = await sql`select count(*)::int as anzahl from pg_locks
          where locktype = 'advisory' and granted and objsubid = 1
            and database = (select oid from pg_database where datname = current_database())
            and classid::bigint = case when hashtext(${sendeschluessel}) < 0 then 4294967295 else 0 end
            and objid::bigint = (hashtext(${sendeschluessel})::bigint & 4294967295)`;
          return row!.anzahl;
        })
        .toBe(0);
      for (let i = 0; i < 2; i++) {
        try {
          const neu = await auftrag.starteAuftrag({
            ...options,
            arbeit: () =>
              gateway.underSendLock(sendeschluessel, "send", async () => {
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
      await ersteFertig;
      for (const id of [erster.auftrag, ...weitere]) {
        await expect.poll(async () => (await auftrag.auftragStand(id)).status).not.toBe("laeuft");
      }
      expect(senden).toBe(1);
      expect(await auftrag.auftragStand(erster.auftrag)).toEqual({ status: "fertig", ergebnis: { ok: true } });
    } finally {
      freigeben();
      await ersteFertig;
      for (const id of [erster.auftrag, ...weitere]) {
        await expect.poll(async () => (await auftrag.auftragStand(id)).status).not.toBe("laeuft");
      }
    }
  });
});
