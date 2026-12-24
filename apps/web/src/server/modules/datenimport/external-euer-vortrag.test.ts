import { ACCOUNTS, type Kontenrahmen, type Versteuerung } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { ExternalImport } from "./external-schema.ts";

/*
 * Eine offene Rechnung steht im übernommenen Journal nur als Saldenvortrag: Forderung an 9000 statt an den Erlös, bei
 * Ist-Versteuerung mit der Umsatzsteuer „nicht fällig“. Die Zahlung ist im Jahr des Zuflusses ganz Betriebseinnahme (§ 11 Abs. 1
 * Satz 1 EStG), netto in Zeile 15 und die Umsatzsteuer in Zeile 17 (Anleitung zur Anlage EÜR 2026).
 */
describe.skipIf(!testDatabaseUrl)("Zahlung auf einen importierten Saldenvortrag in der EÜR (Postgres)", () => {
  let sql: postgres.Sql;
  let imports: typeof import("./external-import.ts");
  let reports: typeof import("../auswertungen/index.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let database: typeof import("../../db/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    imports = await import("./external-import.ts");
    reports = await import("../auswertungen/index.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    database = await import("../../db/index.ts");
  }, 30_000);
  afterAll(async () => {
    await database?.closeDatabase();
    await sql?.end();
  });

  type ExternalJournal = Extract<ExternalImport["entries"][number], { kind: "journal" }>;
  const buchung = (externalId: string, date: string, lines: ExternalJournal["lines"], settles?: string): ExternalJournal => ({
    kind: "journal",
    externalId,
    date,
    description: `Erfunden: ${externalId}`,
    lines,
    ...(settles ? { settles } : {}),
  });
  const soll = (account: string, debit: number) => ({ account, debit, credit: 0 });
  const haben = (account: string, credit: number) => ({ account, debit: 0, credit });

  async function importieren(kontenrahmen: Kontenrahmen, mode: Versteuerung, entries: ExternalJournal[]) {
    await leeren(sql)`truncate company, audit_log, audit_chain, journal_entries, external_imports, lexoffice_imports cascade`;
    await sql`insert into company (id,name,versteuerung,kontenrahmen,rechtsform)
      values (1,'Erfundener Testbetrieb',${mode},${kontenrahmen},'einzelunternehmen')`;
    await imports.runExternalImport("vortrag-test", { version: 2, source: "kanzlei", kontenrahmen, entries }, async () => new Uint8Array());
  }

  /** Gewinn, Einnahmen je Zeile (ohne 0) und was der Abgleich dazu meldet */
  async function jahr(year: number) {
    const { gewinn, einnahmen } = await reports.euerForYear(year);
    const { zeilen, hinweise } = await abgleich.euerAbgleich(year);
    return {
      gewinn,
      einnahmen: Object.fromEntries(einnahmen.filter((z) => z.amount !== 0).map((z) => [z.key, z.amount])),
      abweichungen: abgleich.abweichungen(zeilen).map((z) => [z.posten, z.journal, z.quelle]),
      hinweise,
    };
  }

  describe.each([
    ["SKR03", "ist", "1760"],
    ["SKR04", "soll", "3810"],
  ] as const)("%s/%s", (kr, mode, nichtFaellig) => {
    const a = ACCOUNTS[kr];
    const vortrag = buchung("vortrag", "2026-01-01", [soll(a.forderungen, 11_900), haben("9000", 10_000), haben(nichtFaellig, 1_900)]);
    const zahlung = (id: string, date: string, betrag: number, settles?: string) =>
      buchung(id, date, [soll(a.bank, betrag), haben(a.forderungen, betrag)], settles);
    const bezahlt = { gewinn: 11_900, einnahmen: { einnahmenSteuerpflichtig: 10_000, vereinnahmteUst: 1_900 }, abweichungen: [], hinweise: [] };

    it("Die Zahlung zählt ganz als Einnahme, wie bei der ursprünglichen Rechnungsbuchung", async () => {
      const rechnung = buchung("rechnung", "2025-12-01", [soll(a.forderungen, 11_900), haben(a.erloese[1900], 10_000), haben(nichtFaellig, 1_900)]);
      await importieren(kr, mode, [rechnung, zahlung("zahlung", "2026-02-02", 11_900, "rechnung")]);
      expect(await jahr(2026)).toEqual(bezahlt);

      await importieren(kr, mode, [vortrag, zahlung("zahlung", "2026-02-02", 11_900, "vortrag")]);
      expect(await jahr(2026)).toEqual(bezahlt);
    });

    it("Die Zahlung zählt auch ganz, wenn sie die Steuer in derselben Buchung umbucht", async () => {
      await importieren(kr, mode, [
        vortrag,
        buchung(
          "zahlung",
          "2026-02-02",
          [soll(a.bank, 11_900), haben(a.forderungen, 11_900), soll(nichtFaellig, 1_900), haben(a.ust[1900], 1_900)],
          "vortrag",
        ),
      ]);
      expect(await jahr(2026)).toEqual(bezahlt);
    });

    it("Zwei Raten in zwei Jahren zählen je zur Hälfte, der offene Rest ist keine Abweichung", async () => {
      await importieren(kr, mode, [vortrag, zahlung("rate-1", "2026-02-02", 5_950, "vortrag"), zahlung("rate-2", "2027-02-02", 5_950, "vortrag")]);
      const rate = { gewinn: 5_950, einnahmen: { einnahmenSteuerpflichtig: 5_000, vereinnahmteUst: 950 }, abweichungen: [], hinweise: [] };
      expect(await jahr(2026)).toEqual(rate);
      expect(await jahr(2027)).toEqual(rate);
    });

    it("Solange die vorgetragene Rechnung offen ist, meldet der Abgleich nichts", async () => {
      await importieren(kr, mode, [vortrag]);
      expect(await jahr(2026)).toEqual({ gewinn: 0, einnahmen: {}, abweichungen: [], hinweise: [] });
    });

    it("Ohne Zahlungsbezug zählt sie nicht, und der Abgleich nennt sie ungeklärt", async () => {
      await importieren(kr, mode, [vortrag, zahlung("zahlung", "2026-02-02", 11_900)]);
      const { gewinn, hinweise } = await jahr(2026);
      expect(gewinn).toBe(0);
      expect(hinweise).toEqual([expect.stringContaining("keinen Zahlungsbezug")]);
    });

    /* Erlös bzw. Aufwand und Steuer stehen nicht in der Buchung. Eine Zeile lässt sich nicht erraten, aber auch nicht verschweigen. */
    it.each([
      ["Forderung brutto an 9000", soll(a.forderungen, 11_900), haben("9000", 11_900), soll(a.bank, 11_900), haben(a.forderungen, 11_900)],
      ["Debitor brutto an 9008", soll("10001", 11_900), haben("9008", 11_900), soll(a.bank, 11_900), haben("10001", 11_900)],
      ["Verbindlichkeit an 9000", soll("9000", 11_900), haben(a.verbindlichkeiten, 11_900), soll(a.verbindlichkeiten, 11_900), haben(a.bank, 11_900)],
    ])("%s: Zählt die Zahlung nicht, sagt es der Abgleich", async (_, ...[s1, h1, s2, h2]) => {
      await importieren(kr, mode, [buchung("vortrag", "2026-01-01", [s1, h1]), buchung("zahlung", "2026-02-02", [s2, h2], "vortrag")]);
      const { gewinn, abweichungen, hinweise } = await jahr(2026);
      if (gewinn === 0) expect([...abweichungen, ...hinweise]).not.toEqual([]);
    });
  });
});
