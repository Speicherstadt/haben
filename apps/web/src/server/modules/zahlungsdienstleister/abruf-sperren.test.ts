import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StripeClient } from "@haben/import";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Verbindung entfernen oder ändern, während ihr Abruf speichert (#4175): Beide sperren in derselben Reihenfolge und warten
 * höchstens aufeinander. Der Test hält das Speichern über eine Tabellensperre an, bis auch die zweite Seite wartet.
 */

const HEUTE = new Date("2026-11-07T10:00:00Z");
const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("Sperren von Abruf und Verbindung (Postgres)", () => {
  let psp: typeof import("./index.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    psp = await import("./index.ts");
    psp.setStripeClientFactory(
      ({ apiKey }) =>
        ({
          accountId: async () => `acct_${apiKey.slice(8)}`,
          balanceTransactions: async () => [
            {
              id: `txn_${apiKey.slice(8)}`,
              amount: 2000,
              created: Math.floor(Date.parse("2026-11-05T10:00:00Z") / 1000),
              currency: "eur",
              description: "Zahlung",
              fee: 0,
              net: 2000,
              reporting_category: "charge",
              source: null,
              status: "available",
              type: "charge",
            },
          ],
        }) as unknown as StripeClient,
    );
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  /** Wartet, bis so viele Sitzungen dieser Datenbank an einer Sperre hängen */
  async function wartende(zahl: number) {
    const lies = async () =>
      (await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)[0]!.n as number;
    await expect.poll(lies, { timeout: 8_000, interval: 20 }).toBeGreaterThanOrEqual(zahl);
  }

  async function waehrendDesSpeicherns(id: string, stoeren: () => Promise<unknown>) {
    const halter = await sql.reserve();
    const laufend: Promise<unknown>[] = [];
    try {
      await halter`begin`;
      await halter`lock table import_batches in share mode`;
      laufend.push(psp.abrufen(actor, id, HEUTE));
      await wartende(1);
      laufend.push(stoeren());
      await wartende(2);
    } finally {
      await halter`commit`;
      halter.release();
    }
    return Promise.all(laufend);
  }

  const verbinden = (apiKey: string, name: string) =>
    psp.speichereVerbindung(actor, { provider: "stripe", name, eingabe: { apiKey }, fetchFrom: "2026-11-01" });

  it("Entfernen wartet auf den Abruf, der seine Umsätze übernimmt", async () => {
    const { id } = await verbinden("rk_live_entfernenaaaaa", "Entfernen");
    const [abruf] = await waehrendDesSpeicherns(id, () => psp.entferneVerbindung(actor, id));
    expect(abruf).toMatchObject({ error: null, added: 1 });
    expect(await psp.ladeVerbindung(id)).toBeNull();
  }, 30_000);

  it("Umbenennen wartet ebenso", async () => {
    const { id } = await verbinden("rk_live_umbenennenaaaa", "Umbenennen");
    const bankAccountId = (await psp.ladeVerbindung(id))!.row.bankAccountId;
    const [abruf] = await waehrendDesSpeicherns(id, () =>
      psp.speichereVerbindung(actor, { id, provider: "stripe", name: "Neuer Name", bankAccountId, fetchFrom: "2026-11-01" }),
    );
    expect(abruf).toMatchObject({ error: null, added: 1 });
    expect((await psp.ladeVerbindung(id))!.row.name).toBe("Neuer Name");
  }, 30_000);
});
