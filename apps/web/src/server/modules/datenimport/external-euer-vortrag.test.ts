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

  /** Zeilen der EÜR 2026 mit ihrem Hinweis */
  async function notizen() {
    const { einnahmen, ausgaben } = await reports.euerForYear(2026);
    return [...einnahmen, ...ausgaben].filter((z) => z.note).map((z) => [z.key, z.note]);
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

    // Von Hand nachgebuchter Erlös und die Gegenbuchung dazu
    const nachgebucht = buchung("erloes", "2026-02-02", [soll("9000", 11_900), haben(a.erloese[1900], 10_000), haben(a.ust[1900], 1_900)]);
    const zurueck = buchung("zurueck", "2026-03-03", [haben("9000", 11_900), soll(a.erloese[1900], 10_000), soll(a.ust[1900], 1_900)]);
    const forderung = "Im Saldenvortrag vom 01.01.2026 steht mindestens eine Forderung ohne Umsatzsteuer, die mit 19 % oder 7 % zum ganzen Betrag passt";
    const verbindlichkeit = "Zahlungen auf Verbindlichkeiten aus dem Saldenvortrag vom 01.01.2026 zählen nicht als Ausgabe";
    const zaehltDoppelt = "Sind es dieselben Rechnungen, zählen sie doppelt";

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
      expect(await jahr(2026)).toEqual({
        gewinn: 0,
        einnahmen: {},
        abweichungen: [["EÜR: Gewinn nach der DATEV-Formel", 11_900, 0]],
        hinweise: [expect.stringContaining("keinen Zahlungsbezug")],
      });
    });

    it("Die Auszahlung einer vorgetragenen Gutschrift mindert Einnahme und Umsatzsteuer, nachgebucht doppelt und mit Hinweis", async () => {
      const gutschrift = buchung("vortrag", "2026-01-01", [soll("9000", 10_000), soll(nichtFaellig, 1_900), haben(a.forderungen, 11_900)]);
      const auszahlung = buchung("auszahlung", "2026-02-02", [soll(a.forderungen, 11_900), haben(a.bank, 11_900)], "vortrag");
      await importieren(kr, mode, [gutschrift, auszahlung]);
      expect(await jahr(2026)).toEqual({ ...bezahlt, gewinn: -11_900, einnahmen: { einnahmenSteuerpflichtig: -10_000, vereinnahmteUst: -1_900 } });
      await importieren(kr, mode, [gutschrift, auszahlung, zurueck]);
      const doppelt = await jahr(2026);
      expect([doppelt.gewinn, doppelt.hinweise]).toEqual([-23_800, [expect.stringContaining(zaehltDoppelt)]]);
    });

    it("Hat jemand den Erlös schon nachgebucht, warnt ein Hinweis vor der Doppelzählung, bis eine Gegenbuchung ihn aufhebt", async () => {
      const bezahlung = zahlung("zahlung", "2026-02-02", 11_900, "vortrag");
      const steuer = buchung("steuer", "2026-02-02", [soll(nichtFaellig, 1_900), haben("9000", 1_900)]);
      await importieren(kr, mode, [vortrag, bezahlung, nachgebucht, steuer]);
      const doppelt = await jahr(2026);
      expect([doppelt.gewinn, doppelt.hinweise]).toEqual([23_800, [expect.stringContaining(zaehltDoppelt)]]);
      expect(await notizen()).toEqual([["einnahmenSteuerpflichtig", expect.stringContaining(zaehltDoppelt)]]);
      await importieren(kr, mode, [vortrag, bezahlung, nachgebucht, steuer, zurueck]);
      expect(await jahr(2026)).toEqual(bezahlt);
    });

    it("Aus einem Bruttovortrag zählt der nachgebuchte Erlös einmal: kein Hinweis auf eine Doppelzählung, außer wegen einer zweiten Rechnung", async () => {
      await importieren(kr, mode, [bruttovortrag, zahlung("zahlung", "2026-02-02", 11_900, "vortrag"), nachgebucht]);
      const { gewinn, hinweise } = await jahr(2026);
      expect([gewinn, hinweise]).toEqual([11_900, [expect.stringContaining(forderung)]]);
      // Mit einer zweiten Rechnung, deren Vortrag die Umsatzsteuer nennt, stehen beide Hinweise an derselben Zeile
      const zweite = { ...vortrag, externalId: "vortrag-2" };
      const zahlungen = [zahlung("zahlung", "2026-02-02", 11_900, "vortrag"), zahlung("zahlung-2", "2026-03-02", 11_900, "vortrag-2")];
      await importieren(kr, mode, [bruttovortrag, zweite, ...zahlungen, nachgebucht]);
      expect((await jahr(2026)).hinweise).toHaveLength(2);
      expect(await notizen()).toEqual([["einnahmenSteuerpflichtig", expect.stringMatching(new RegExp(`${forderung}.*${zaehltDoppelt}`))]]);
    });

    it("Die Übersicht nach Zahlung einer GmbH zählt sie auch und liefert den Hinweis zu dem, was nicht zählt", async () => {
      await importieren(kr, mode, [vortrag, zahlung("zahlung", "2026-02-02", 11_900, "vortrag")], "gmbh");
      expect(await jahr(2026)).toEqual(bezahlt);
      await importieren(kr, mode, [bruttovortrag, zahlung("zahlung", "2026-02-02", 11_900, "vortrag")], "gmbh");
      const euer = await reports.euerForYear(2026);
      expect([euer.gewinn, euer.importHinweise]).toEqual([0, [expect.stringContaining(forderung)]]);
    });

    /*
     * Die Buchung nennt weder Erlös bzw. Aufwand noch die Zeile der EÜR. Haben rät nicht: Die Zahlung zählt nicht, der Hinweis
     * sagt es, und die Gegenprobe zeigt den Betrag.
     */
    it.each([
      ["Forderung brutto an 9000", forderung, bruttovortrag.lines],
      ["Verbindlichkeit mit Vorsteuer", verbindlichkeit, [soll("9000", 10_000), soll(a.vorsteuer[1900], 1_900), haben(a.verbindlichkeiten, 11_900)]],
    ])("%s: Die Zahlung zählt nicht, Hinweis und Abgleich nennen sie", async (_, hinweis, lines) => {
      const [posten] = lines.filter((z) => z.account === a.forderungen || z.account === a.verbindlichkeiten);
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
      expect(await notizen()).toEqual([[hinweis === forderung ? "einnahmenSteuerpflichtig" : "vorsteuer", expect.stringContaining(hinweis)]]);
    });
  });
});
