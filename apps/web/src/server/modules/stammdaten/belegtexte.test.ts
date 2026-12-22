import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { belegtexteSchema } from "./belegtexte.ts";

describe("Import alter Belegtexte aus #1211", () => {
  it("übernimmt bisherige Zahlungssätze mit alten Platzhaltern", () => {
    expect(
      belegtexteSchema.safeParse({
        "rechnung.zahlung.ueberweisung": {
          de: "Bitte {betrag} an {iban} unter {nummer} zahlen.",
          en: "Please pay {betrag} to {iban}, invoice {nummer}.",
        },
        "angebot.schlusssatz": { de: "Angebot bis {gueltig}." },
      }).success,
    ).toBe(true);
    expect(
      belegtexteSchema.safeParse({ "rechnung.zahlung.ueberweisung": { de: "Bitte {kunde}, {firma}, {anrede}, {ansprechpartner}, {art} zahlen." } }).success,
    ).toBe(true);
    expect(belegtexteSchema.safeParse({ "rechnung.zahlung.ueberweisung": { de: "Bitte {not_a_token} zahlen." } }).success).toBe(false);
    expect(belegtexteSchema.safeParse({ "rechnung.zahlung.ueberweisung": { de: "Bis {gueltig}." } }).success).toBe(false);
    expect(belegtexteSchema.safeParse({ "angebot.schlusssatz": { de: "Bis {faellig}." } }).success).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl)("Eigene Belegtexte speichern (Postgres, #3630)", () => {
  let sql: postgres.Sql;
  let belegtexte: typeof import("./belegtexte.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    belegtexte = await import("./belegtexte.ts");
    await sql`insert into company (id, name) values (1, 'Testfirma') on conflict (id) do nothing`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("speichert nur vollständige Platzhaltertexte und setzt einzelne Sprache zurück", async () => {
    const text = "Bitte bis {faellig} zahlen.";
    await expect(belegtexte.saveBelegtext("test-user", { slug: "rechnung.zahlung.ueberweisung", sprache: "de", text: "Bitte zahlen." })).rejects.toThrow(
      "Platzhalter {faellig} fehlt im Text.",
    );
    expect(await belegtexte.loadBelegtexte()).toEqual({});

    await belegtexte.saveBelegtext("test-user", { slug: "rechnung.zahlung.ueberweisung", sprache: "de", text });
    await belegtexte.saveBelegtext("test-user", {
      slug: "rechnung.zahlung.ueberweisung",
      sprache: "en",
      text: "Please pay by {faellig}.",
    });
    await belegtexte.resetBelegtext("test-user", "rechnung.zahlung.ueberweisung", "de");
    expect(await belegtexte.loadBelegtexte()).toEqual({ "rechnung.zahlung.ueberweisung": { en: "Please pay by {faellig}." } });
  });
});
