import type { ElsterClient } from "@haben/elster";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Bilanzfehler eines bereits abgeschlossenen Jahres (Postgres)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await sql?.end();
  });

  it.each(["SKR03", "SKR04"] as const)(
    "%s: erhält den Abschluss, sperrt die E-Bilanz vor dem Client und nennt den Fehler bei KSt/GewSt als Hinweis",
    async (kontenrahmen) => {
      await leeren(sql)`truncate employees, payslips, journal_entries, year_closings, annual_submissions, company cascade`;
      await sql`insert into company (id, name, bundesland, rechtsform, kontenrahmen)
      values (1, 'Nordlicht GmbH', 'BY', 'gmbh', ${kontenrahmen})`;
      const { createManualEntry } = await import("../buchhaltung/manual.ts");
      await createManualEntry(
        "abschluss-test",
        {
          kind: "eroeffnung",
          date: "2025-01-01",
          description: "Unvollständiger Altbestand",
          lines: [
            { account: kontenrahmen === "SKR03" ? "1200" : "1800", debit: 2500000, credit: 0 },
            { account: "9000", debit: 0, credit: 2500000 },
          ],
        },
        "2026-02-10",
      );
      // Bestand vor den neuen Abschlusskontrollen: direkt über den vorhandenen Abschluss-Trigger versiegeln.
      await sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', 'abschluss-test', true)`;
        await tx`insert into year_closings (year) values (2025)`;
      });
      const vorher = await sql`select * from year_closings where year = 2025`;
      const { jahresabschluss } = await import("./abschluss.ts");
      const stand = await jahresabschluss(2025, "2026-02-10");
      expect(stand.kapitalgesellschaft && stand.status?.intact).toBe(true);
      expect(stand.kapitalgesellschaft && stand.issues).toContainEqual({ tone: "fehler", text: expect.stringMatching(/9000.*nicht ausgeglichen/) });

      const client: ElsterClient = { validate: vi.fn(), send: vi.fn(), fetchPostfach: vi.fn() };
      const { submitEbilanz } = await import("../jahreserklaerung/ebilanz.ts");
      const { kapgErklaerungen, submitKapg } = await import("../jahreserklaerung/kapg-erklaerung.ts");
      for (const kind of ["validate", "test", "send"] as const) {
        const options = { kind, today: "2026-02-10", herstellerId: "12345" };
        await expect(submitEbilanz("abschluss-test", 2025, client, options)).rejects.toThrow(/9000.*nicht ausgeglichen/);
        // Entscheidung des Maintainers zu #2100: Im abgeschlossenen Jahr sperrt der Bilanzfehler KSt/GewSt nicht mehr;
        // hier sperren nur die fehlenden Angaben zur Erklärung.
        for (const form of ["kst", "gewst"] as const) {
          await expect(submitKapg("abschluss-test", form, 2025, client, options)).rejects.toThrow(/Hebesatz und Verlustvorträge fehlen/);
          await expect(submitKapg("abschluss-test", form, 2025, client, options)).rejects.not.toThrow(/9000/);
        }
      }
      const erklaerungen = await kapgErklaerungen(2025, "2026-02-10");
      for (const form of ["kst", "gewst"] as const) {
        expect(erklaerungen?.[form].issues).toContainEqual(
          expect.objectContaining({ tone: "hinweis", text: expect.stringMatching(/9000.*nicht ausgeglichen/) }),
        );
      }
      expect(client.validate).not.toHaveBeenCalled();
      expect(client.send).not.toHaveBeenCalled();
      expect(await sql`select * from annual_submissions`).toEqual([]);
      expect(await sql`select * from year_closings where year = 2025`).toEqual(vorher);
    },
  );
});
