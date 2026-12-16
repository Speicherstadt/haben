import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// TDD-Review #2389, Gegenprobe: mocoId aus dem Einstellungsexport kommt beim Übernehmen am Kontakt an; ältere Dateien ohne Feld gehen weiter
const MIT = "6b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const OHNE = "7c2a3b4d-5e6f-4b7c-8d9e-0f1a2b3c4d5e";
const kontakt = (id: string, name: string, extra: Record<string, unknown>) => ({
  id,
  name,
  kundennummer: null,
  lieferantennummer: null,
  lexofficeId: null,
  sevdeskId: null,
  fastbillId: null,
  archivedAt: null,
  strasse: "",
  plz: "",
  ort: "",
  land: "DE",
  email: "",
  ustId: "",
  iban: "",
  leitwegId: "",
  defaultFormat: null,
  debitorNr: null,
  kreditorNr: null,
  ...extra,
});

describe.skipIf(!testDatabaseUrl)("TDD-Review #2389: mocoId im Einstellungsimport (Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("übernimmt die MOCO-Herkunft am Kontakt, eine Datei ohne das Feld ergibt null", async () => {
    const { withActor } = await import("../../db/actor.ts");
    const { kontakteUebernehmen } = await import("./uebernahme.ts");
    await withActor("test-user", (tx) =>
      kontakteUebernehmen(tx, "test-user", [kontakt(MIT, "Muster GmbH", { mocoId: "770" }), kontakt(OHNE, "Alt GmbH", {})], []),
    );
    expect(await sql`select id, moco_id from contacts where id in (${MIT}, ${OHNE}) order by name desc`).toEqual([
      { id: MIT, moco_id: "770" },
      { id: OHNE, moco_id: null },
    ]);
  });
});
