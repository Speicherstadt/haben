import { describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, umgebung, umsatz } from "../auswertungen/test-korrektur-ausbuchung.ts";

/*
 * Aufteilung gegen gleichzeitiges Archivieren eines eigenen Kontos (#3593): Beide schreiben ins Änderungsprotokoll. Sperrte die Aufteilung
 * das Konto erst bei seinem Teil, hielte sie das Protokoll schon und beide warteten aufeinander.
 */
describe.skipIf(!testDatabaseUrl)("Sperrfolge einer Aufteilung mit eigenem Konto (Postgres, #3593)", () => {
  const u = umgebung();

  it.each([
    { art: "Privat", account: "1801", parentCategory: "privatentnahmen", teil: (ownAccountId: string) => ({ kind: "privat", ownAccountId }) },
    {
      art: "Kategorie",
      account: "4926",
      parentCategory: "telefon",
      teil: (ownAccountId: string) => ({ kind: "kategorie", kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId } }),
    },
  ] as const)("$art: wartet auf das Archivieren und lehnt danach ab", async ({ account, parentCategory, teil }) => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const { createOwnAccount } = await import("../eigene-konten/index.ts");
    const id = await createOwnAccount(actor, { account, name: "Beispiel", parentCategory });
    const transactionId = await umsatz(u, -10_00);
    const { aufteilung } = await u.sql.begin(async (tx) => {
      await tx`select id from own_accounts where id = ${id} for update`;
      const parts = [
        { kind: "gebuehren" as const, amount: -1_00 },
        { ...teil(id), amount: -9_00 },
      ];
      // Das Ergebnis erst nach dem Commit abwarten
      const aufteilung = Promise.allSettled([u.bank.allocateSplit(actor, { transactionId, parts } as Parameters<typeof u.bank.allocateSplit>[1])]);
      await vi.waitFor(
        async () => {
          const warten = await u.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
          expect(warten).toHaveLength(1);
        },
        { timeout: 10_000, interval: 20 },
      );
      await tx`update own_accounts set archived_at = now() where id = ${id}`;
      return { aufteilung };
    });
    const [ergebnis] = await aufteilung;
    expect(ergebnis).toMatchObject({ status: "rejected", reason: { message: "Das eigene Konto ist archiviert." } });
    expect(await u.sql`select id from allocations`).toHaveLength(0);
  });
});
