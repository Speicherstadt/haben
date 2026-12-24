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

  async function importieren(kontenrahmen: Kontenrahmen, mode: Versteuerung, entries: ExternalJournal[], rechtsform = "einzelunternehmen") {
    await leeren(sql)`truncate company, audit_log, audit_chain, journal_entries, external_imports, lexoffice_imports cascade`;
    await sql`insert into company (id,name,versteuerung,kontenrahmen,rechtsform)
      values (1,'Erfundener Testbetrieb',${mode},${kontenrahmen},${rechtsform})`;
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
    const bruttovortrag = buchung("vortrag", "2026-01-01", [soll(a.forderungen, 11_900), haben("9000", 11_900)]);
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
        buchung("zahlung", "2026-02-02", [soll(a.bank, 11_900), haben(a.forderungen, 11_900), soll(nichtFaellig, 1_900), haben(a.ust[1900], 1_900)], "vortrag"),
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

    it("Zum Steuersatz 7 % und mit einem Cent Rundung zählt sie genauso", async () => {
      // 33,35 € zu 7 % sind 2,33 €, die Rechnung nannte nach Zeilen gerundet 2,34 €
      const posten = buchung("vortrag", "2026-01-01", [soll(a.forderungen, 3_569), haben("9000", 3_335), haben(a.ustNichtFaellig[700], 234)]);
      await importieren(kr, mode, [posten, zahlung("zahlung", "2026-02-02", 3_569, "vortrag")]);
      expect(await jahr(2026)).toEqual({ ...bezahlt, gewinn: 3_569, einnahmen: { einnahmenSteuerpflichtig: 3_335, vereinnahmteUst: 234 } });
    });

    it("Die Auszahlung einer vorgetragenen Gutschrift mindert Einnahme und Umsatzsteuer", async () => {
      const gutschrift = buchung("vortrag", "2026-01-01", [soll("9000", 10_000), soll(nichtFaellig, 1_900), haben(a.forderungen, 11_900)]);
      await importieren(kr, mode, [gutschrift, buchung("auszahlung", "2026-02-02", [soll(a.forderungen, 11_900), haben(a.bank, 11_900)], "vortrag")]);
      expect(await jahr(2026)).toEqual({ ...bezahlt, gewinn: -11_900, einnahmen: { einnahmenSteuerpflichtig: -10_000, vereinnahmteUst: -1_900 } });
    });

    it("Debitor brutto an 9008 und die Steuer an 9000 in einer Buchung nennen den Erlös auch", async () => {
      const posten = buchung("vortrag", "2026-01-01", [soll("10001", 11_900), haben("9008", 11_900), soll("9000", 1_900), haben(nichtFaellig, 1_900)]);
      await importieren(kr, mode, [posten, buchung("zahlung", "2026-02-02", [soll(a.bank, 11_900), haben("10001", 11_900)], "vortrag")]);
      expect(await jahr(2026)).toEqual(bezahlt);
    });

    it("Die Übersicht nach Zahlung einer GmbH zählt sie auch und nennt, was nicht zählt", async () => {
      await importieren(kr, mode, [vortrag, zahlung("zahlung", "2026-02-02", 11_900, "vortrag")], "gmbh");
      expect(await jahr(2026)).toEqual(bezahlt);
      await importieren(kr, mode, [bruttovortrag, zahlung("zahlung", "2026-02-02", 11_900, "vortrag")], "gmbh");
      const euer = await reports.euerForYear(2026);
      expect([euer.gewinn, euer.importHinweise]).toEqual([0, [expect.stringContaining("Zahlungen auf Forderungen aus dem Saldenvortrag")]]);
    });

    /*
     * Die Buchung nennt weder Erlös bzw. Aufwand noch die Zeile der EÜR. Haben rät nicht: Die Zahlung zählt nicht, der Hinweis
     * sagt es, und die Gegenprobe zeigt den Betrag.
     */
    const forderung = "Zahlungen auf Forderungen aus dem Saldenvortrag vom 01.01.2026 zählen nicht als Einnahme";
    const verbindlichkeit = "Zahlungen auf Verbindlichkeiten aus dem Saldenvortrag vom 01.01.2026 zählen nicht als Ausgabe";
    it.each([
      ["Forderung brutto an 9000", forderung, bruttovortrag.lines],
      ["Debitor brutto an 9008", forderung, [soll("10001", 11_900), haben("9008", 11_900)]],
      ["19 % und steuerfrei gemischt", forderung, [soll(a.forderungen, 11_900), haben("9000", 10_950), haben(nichtFaellig, 950)]],
      ["Steuer eines anderen EU-Landes", forderung, [soll(a.forderungen, 11_900), haben("9000", 10_000), haben(kr === "SKR03" ? "1767" : "3817", 1_900)]],
      ["Verbindlichkeit an 9000", verbindlichkeit, [soll("9000", 11_900), haben(a.verbindlichkeiten, 11_900)]],
      ["Verbindlichkeit mit Vorsteuer", verbindlichkeit, [soll("9000", 10_000), soll(a.vorsteuer[1900], 1_900), haben(a.verbindlichkeiten, 11_900)]],
    ])("%s: Die Zahlung zählt nicht, Hinweis und Abgleich nennen sie", async (_, hinweis, lines) => {
      const [posten] = lines.filter((z) => z.account === "10001" || z.account === a.forderungen || z.account === a.verbindlichkeiten);
      const { account, debit, credit } = posten!;
      const ausgleich = [
        { account, debit: credit, credit: debit },
        { account: a.bank, debit, credit },
      ];
      await importieren(kr, mode, [buchung("vortrag", "2026-01-01", lines), buchung("zahlung", "2026-02-02", ausgleich, "vortrag")]);
      expect(await jahr(2026)).toEqual({
        gewinn: 0,
        einnahmen: {},
        abweichungen: [["EÜR: Gewinn nach der DATEV-Formel", debit - credit, 0]],
        hinweise: [expect.stringContaining(`EÜR 2026 – ${hinweis}`)],
      });
      const euer = await reports.euerForYear(2026);
      expect(euer.importHinweise).toEqual([expect.stringContaining(hinweis)]);
      expect([...euer.einnahmen, ...euer.ausgaben].filter((z) => z.note).map((z) => [z.key, z.note])).toEqual([
        [hinweis === forderung ? "einnahmenSteuerpflichtig" : "vorsteuer", euer.importHinweise![0]],
      ]);
    });
  });
});
