import { sql } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Werte zum Vergleich zweier Belege (Postgres)", () => {
  let client: postgres.Sql;
  let db: typeof import("../../db/index.ts").db;
  let vergleich: typeof import("./vergleichswerte.ts");

  beforeAll(async () => {
    client = await setupTestDb();
    db = (await import("../../db/index.ts")).db;
    vergleich = await import("./vergleichswerte.ts");
  }, 30_000);

  afterAll(async () => {
    await client?.end();
  });

  async function nummer(text: string): Promise<string> {
    const [zeile] = await db.execute<{ wert: string }>(sql`select ${vergleich.nummerZumVergleich(sql`${text}::text`)} as wert`);
    return zeile!.wert;
  }

  it("übergeht Steuerzeichen wie die übrigen unsichtbaren Zeichen", async () => {
    expect(await nummer("RE\u0001-\u0008\u000e\u001f20\u007f2\u00856\u009f")).toBe("re-2026");
  });

  it("lässt normalen Text stehen, Tab und Zeilenumbruch gelten als Leerraum", async () => {
    expect(await nummer("Müller\t12\r\n34")).toBe("müller1234");
    const [zeile] = await db.execute<{ wert: string }>(
      sql`select ${vergleich.lieferantZumVergleich({ supplierContactId: sql`null::text`, supplierUstId: sql`''::text`, supplierName: sql`${"Muster\u0001 AG\tNord\nSüd"}::text` }).name} as wert`,
    );
    expect(zeile!.wert).toBe("muster ag\tnord\nsüd");
  });
});
