import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Die Seite blendet Warnungen mit `laufend` aus (cardIssues, sperrgrund) und sagt stattdessen einmal „Läuft noch“
 * (TaxYearStatus). Das Kennzeichen setzt der Server; nur die Sperre des laufenden Jahres darf es tragen.
 */
describe.skipIf(!testDatabaseUrl)("Kennzeichen laufend an der Sperre des laufenden Jahres (Postgres)", () => {
  let sql: postgres.Sql;
  let erklaerung: typeof import("./kapg-erklaerung.ts");
  let hinweise: typeof import("./erklaerung-hinweise.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    erklaerung = await import("./kapg-erklaerung.ts");
    hinweise = await import("./erklaerung-hinweise.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("Einzelunternehmen: die Sperre des laufenden Jahres trägt laufend, ein vergangenes Jahr hat keine", () => {
    expect(hinweise.yearIssues(2026, "2026-02-10")).toEqual([
      { tone: "fehler", text: "Die Erklärung lässt sich erst nach Ablauf des Jahres übermitteln.", laufend: true },
    ]);
    expect(hinweise.yearIssues(2025, "2026-02-10")).toEqual([]);
  });

  it("GmbH: „Das Jahr … ist noch nicht vorbei“ aus dem Jahresabschluss trägt laufend, die übrigen Warnungen nicht", async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, document_amounts, documents, corporate_tax_inputs, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, taetigkeit)
      values (1, 'Nordlicht GmbH', 'Hafenallee 3', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'SKR04', 'soll', 'gmbh', 'Entwicklung von Software')`;
    const stand = await erklaerung.kapgErklaerungen(2026, "2026-02-10");
    for (const form of ["kst", "gewst"] as const) {
      const issues = stand![form].issues;
      expect(issues).toContainEqual(expect.objectContaining({ tone: "fehler", text: "Das Jahr 2026 ist noch nicht vorbei.", laufend: true }));
      // Nur diese eine: Alles andere bleibt auf der Karte sichtbar und gezählt
      expect(issues.filter((i) => i.laufend).map((i) => i.text)).toEqual(["Das Jahr 2026 ist noch nicht vorbei."]);
    }
    const vorjahr = await erklaerung.kapgErklaerungen(2025, "2026-02-10");
    expect(vorjahr!.kst.issues.filter((i) => i.laufend)).toEqual([]);
  });
});
