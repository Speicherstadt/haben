import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type postgres from "postgres";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Tags an archivierten Kontakten (#2377)", () => {
  let sql: postgres.Sql;
  let tags: typeof import("./index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  beforeAll(async () => {
    sql = await setupTestDb();
    tags = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate contact_tags, tags, contact_versions, contacts, company, audit_log cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  it("Zahl am Link passt zur Liste mit Archivierten, auf die er führt", async () => {
    await sql`insert into contacts(name) values ('Aktiv')`;
    await sql`insert into contacts(name, archived_at) values ('Alt', now())`;
    await sql`insert into tags(name) values ('Messe')`;
    await sql`insert into contact_tags(contact_id, tag_id) select c.id, t.id from contacts c, tags t`;
    const [tag] = await tags.listTags();
    const liste = await stammdaten.listContacts(true, undefined, "", [tag!.id]);
    expect(liste).toHaveLength(tag!.uses);
  });
});
