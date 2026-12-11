import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Zuordnung von Kontakt und Käufer der E-Rechnung (BT-44, BT-48): Vorschlag im Formular und „Alle eindeutigen übernehmen“.
// fremdrechnung.ts braucht die Umgebung der Tests mit Datenbank, die Funktion selbst liest nichts.
describe.skipIf(!testDatabaseUrl)("passtZumKaeufer", () => {
  let passtZumKaeufer: typeof import("./fremdrechnung.ts").passtZumKaeufer;
  let sql: postgres.Sql;
  const kaeufer = (buyer: { name?: string; vatId?: string | null }) => ({ buyer }) as Parameters<typeof passtZumKaeufer>[0];

  beforeAll(async () => {
    sql = await setupTestDb();
    ({ passtZumKaeufer } = await import("./fremdrechnung.ts"));
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  it("USt-IdNr. mit Leerzeichen und in Kleinbuchstaben gleicht der ohne", () => {
    expect(passtZumKaeufer(kaeufer({ name: "Hafenkontor GmbH", vatId: "DE123456789" }), { name: "Anderer Name", ustId: "de 123 456 789" })).toBe(true);
    expect(passtZumKaeufer(kaeufer({ name: "Hafenkontor GmbH", vatId: "de 123 456 789" }), { name: "Anderer Name", ustId: "DE123456789" })).toBe(true);
  });

  it("mit USt-IdNr. des Käufers entscheidet nur sie, nicht der Name", () => {
    expect(passtZumKaeufer(kaeufer({ name: "Hafenkontor GmbH", vatId: "DE123456789" }), { name: "Hafenkontor GmbH", ustId: "" })).toBe(false);
  });

  it("ohne USt-IdNr. der Name, ohne Groß- und Kleinschreibung und Leerzeichen am Rand", () => {
    expect(passtZumKaeufer(kaeufer({ name: " Hafenkontor GmbH ", vatId: null }), { name: "hafenkontor gmbh", ustId: "DE999999999" })).toBe(true);
    expect(passtZumKaeufer(kaeufer({ name: "", vatId: null }), { name: "", ustId: "" })).toBe(false);
  });
});
