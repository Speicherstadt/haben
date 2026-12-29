import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Derselbe Angriff über Upload und Ansicht: Die Datei nimmt der Upload an, die Antwort wächst mit Zeilen × Namenslänge (#3902)
describe.skipIf(!testDatabaseUrl)("Angriff: kleine E-Rechnung, riesige Antwort (Postgres, #3902)", () => {
  let documents: typeof import("./documents.ts");
  let modul: typeof import("./e-rechnung.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    modul = await import("./e-rechnung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate documents, contact_versions, contacts cascade`;
  });

  it("antwortet auf 36 KB XML nicht mit Megabytes", async () => {
    const name = "n".repeat(10_000);
    const xml = `<CrossIndustryInvoice><${name}>${"<a>1</a>".repeat(2000)}</${name}></CrossIndustryInvoice>`;
    const { id } = await documents.uploadDocument("test-user", { bytes: new TextEncoder().encode(xml), filename: "re.xml" });
    expect(JSON.stringify(await modul.belegERechnung(id)).length).toBeLessThan(2_000_000);
  }, 30_000);
});
