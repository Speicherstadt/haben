import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Review #3694: Verdachte zu Tags an Kontakten, gegen PostgreSQL */

describe.skipIf(!testDatabaseUrl)("Review Tags (PostgreSQL, #2377)", () => {
  let sql: postgres.Sql;
  let tags: typeof import("./index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  const actor = "test-tags-review";
  const input = (name: string, extra: { tags?: string[] } = {}) => ({
    kundennummer: "",
    name,
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
    ...extra,
  });
  const namesOf = async (contactId: string) => ((await tags.tagsOfContacts([contactId])).get(contactId) ?? []).map((t) => t.name);

  beforeAll(async () => {
    sql = await setupTestDb();
    tags = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate contact_tags, tags, contact_versions, contacts, company, audit_log cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  it("ordnet einen Tag mit „İ“ (Kunde in İstanbul) dem Kontakt zu", async () => {
    // JS: "İ".toLowerCase() = "i̇" (i + U+0307), PostgreSQL lower('İ') = 'i': ensureTags findet den eben angelegten Tag nicht wieder
    const contact = await stammdaten.createContact(actor, input("Boğaziçi Ltd.", { tags: ["İstanbul"] }));
    expect(await namesOf(contact.id)).toEqual(["İstanbul"]);
  });

  it("ordnet einen Tag mit griechischem Schluss-Sigma zu", async () => {
    // JS: "ΟΔΟΣ".toLowerCase() = "οδος" (ς), PostgreSQL lower = 'οδοσ' (σ)
    const contact = await stammdaten.createContact(actor, input("Athen AE", { tags: ["ΟΔΟΣ"] }));
    expect(await namesOf(contact.id)).toEqual(["ΟΔΟΣ"]);
  });

  it("ordnet einen Tag zu, dessen Name nach dem Angleichen noch mit # beginnt", async () => {
    // tagName("# #VIP") = "#VIP", tagKey("#VIP") = tagName("#VIP").toLowerCase() = "vip", lower('#VIP') = '#vip'
    const contact = await stammdaten.createContact(actor, input("Nordwerk", { tags: ["# #VIP"] }));
    expect(await namesOf(contact.id)).toHaveLength(1);
  });

  it("liest die Tags auch für sehr viele Kontakte (Kontaktliste, Jahresarchiv)", async () => {
    // Jahresarchiv und Kontaktliste geben alle Kontakte an tagsOfContacts; PostgreSQL nimmt höchstens 65535 Parameter
    const ids = Array.from({ length: 70_000 }, () => randomUUID());
    await expect(tags.tagsOfContacts(ids)).resolves.toEqual(new Map());
  }, 60_000);

  it("verkraftet mehr Zuordnungen je Block, als eine Funktion Argumente nimmt", async () => {
    // 1.000.000 Zeilen aus einem Block; `push(...zeilen)` bräche mit „RangeError“ ab
    const viele = Array.from({ length: 1_000_000 }, (_, i) => ({ contactId: String(i), id: "t", name: "T" }));
    const kette = { from: () => kette, innerJoin: () => kette, where: async () => viele };
    const q = { select: () => kette } as unknown as Parameters<typeof tags.tagsOfContacts>[1];
    expect((await tags.tagsOfContacts(["0"], q)).size).toBe(1_000_000);
  }, 60_000);
});
