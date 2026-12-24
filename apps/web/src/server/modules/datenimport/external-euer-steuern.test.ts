import { ACCOUNTS, type Kontenrahmen, type Versteuerung } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { ExternalImport } from "./external-schema.ts";

describe.skipIf(!testDatabaseUrl)("Steueranteile importierter Teilzahlungen in der EÜR (Postgres, #3262)", () => {
  let sql: postgres.Sql;
  let imports: typeof import("./external-import.ts");
  let reports: typeof import("../auswertungen/index.ts");
  let database: typeof import("../../db/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    imports = await import("./external-import.ts");
    reports = await import("../auswertungen/index.ts");
    database = await import("../../db/index.ts");
  }, 30_000);
  afterAll(async () => {
    await database?.closeDatabase();
    await sql?.end();
  });

  async function reset(kr: Kontenrahmen, mode: Versteuerung, kleinunternehmer = false) {
    await leeren(sql)`truncate company, audit_log, audit_chain, journal_entries, external_imports, lexoffice_imports cascade`;
    await sql`insert into company (id,name,versteuerung,kontenrahmen,rechtsform,kleinunternehmer)
      values (1,'Erfundener Testbetrieb',${mode},${kr},'einzelunternehmen',${kleinunternehmer})`;
  }

  type ExternalJournal = Extract<ExternalImport["entries"][number], { kind: "journal" }>;
  const buchung = (externalId: string, date: string, lines: ExternalJournal["lines"], settles?: string): ExternalJournal => ({
    kind: "journal",
    externalId,
    date,
    description: `Erfunden: ${externalId}`,
    lines,
    ...(settles ? { settles } : {}),
  });
  const satz = (soll: string, haben: string, betrag: number) => [
    { account: soll, debit: betrag, credit: 0 },
    { account: haben, debit: 0, credit: betrag },
  ];
  const importieren = (kontenrahmen: Kontenrahmen, entries: ExternalJournal[]) =>
    imports.runExternalImport("euer-test", { version: 2, source: "kanzlei", kontenrahmen, entries }, async () => new Uint8Array());

  for (const [kr, mode, eu] of [
    ["SKR03", "ist", "1767"],
    ["SKR04", "soll", "3817"],
  ] as const) {
    const a = ACCOUNTS[kr];
    const rechnung = buchung("rechnung", "2026-10-01", [
      { account: a.forderungen, debit: 12_000, credit: 0 },
      { account: a.erloeseSonder.eu_sonstige, debit: 0, credit: 10_000 },
      { account: eu, debit: 0, credit: 2_000 },
    ]);

    it(`${kr}/${mode}: Teilzahlung über Geldtransit enthält den bezahlten Anteil der EU-Umsatzsteuer`, async () => {
      await reset(kr, mode);
      await importieren(kr, [
        rechnung,
        buchung("teilzahlung", "2026-11-02", satz(a.geldtransit, a.forderungen, 6_000), "rechnung"),
        buchung("auszahlung", "2026-11-03", satz(a.bank, a.geldtransit, 6_000)),
      ]);
      const { zeilen, hinweise } = await reports.euerAbgleich(2026);
      expect(zeilen.find((z) => z.posten === "EÜR: Gewinn nach der DATEV-Formel")).toMatchObject({ journal: 6_000, quelle: 6_000 });
      expect(hinweise).toContainEqual(expect.stringContaining(eu));
      const euer = await reports.euerForYear(2026);
      expect(euer.einnahmen.find((z) => z.key === "einnahmenSteuerfrei")?.amount).toBe(6_000);
    });

    it.each([false, true])(`${kr}/${mode}: Monatswerte ohne EU-Umsatzsteuer bei Teilzahlung und Rückzahlung (Kleinunternehmer %s)`, async (ku) => {
      await reset(kr, mode, ku);
      await importieren(kr, [
        rechnung,
        buchung("teilzahlung", "2026-11-02", satz(a.bank, a.forderungen, 6_000), "rechnung"),
        buchung("rueckzahlung", "2026-12-03", satz(a.forderungen, a.bank, 1_200), "rechnung"),
      ]);
      const euer = await reports.euerForYear(2026);
      expect(euer.gewinn).toBe(4_800);
      const zeile = ku ? "einnahmenKleinunternehmer" : "einnahmenSteuerfrei";
      expect(euer.einnahmen.find((z) => z.key === zeile)?.amount).toBe(4_800);
      expect(euer.monthly.einnahmen.slice(9)).toEqual([0, 5_000, -1_000]);
      expect(euer.monthly.einnahmen.reduce((summe, betrag) => summe + betrag, 0)).toBe(4_000);
    });

    it(`${kr}/${mode}: halbe Zahlung einer Rechnung mit zwei Steuersätzen enthält die halbe Umsatzsteuer`, async () => {
      await reset(kr, mode);
      const ust = kr === "SKR03" ? "1770" : "3800";
      await importieren(kr, [
        buchung("rechnung", "2026-10-01", [
          { account: a.forderungen, debit: 2_278, credit: 0 },
          { account: a.erloese[1900], debit: 0, credit: 1_006 },
          { account: ust, debit: 0, credit: 191 },
          { account: a.erloese[700], debit: 0, credit: 1_010 },
          { account: ust, debit: 0, credit: 71 },
        ]),
        buchung("teilzahlung", "2026-11-02", satz(a.bank, a.forderungen, 1_139), "rechnung"),
      ]);
      // Die Hälfte von 20,16 € netto und 2,62 € Steuer ist ohne Rundung darstellbar.
      const euer = await reports.euerForYear(2026);
      expect(euer.einnahmen.find((z) => z.key === "vereinnahmteUst")?.amount).toBe(131);
      expect(euer.monthly.einnahmen[10]).toBe(1_008);
    });

    it(`${kr}/${mode}: halbe Zahlung bei zwei EU-Steuersätzen ergibt den halben Nettoerlös`, async () => {
      await reset(kr, mode);
      await importieren(kr, [
        buchung("rechnung", "2026-10-01", [
          { account: a.forderungen, debit: 2_318, credit: 0 },
          { account: a.erloeseSonder.eu_sonstige, debit: 0, credit: 1_005 },
          { account: eu, debit: 0, credit: 201 },
          { account: a.erloeseSonder.eu_sonstige, debit: 0, credit: 1_011 },
          { account: eu, debit: 0, credit: 101 },
        ]),
        buchung("teilzahlung", "2026-11-02", satz(a.bank, a.forderungen, 1_159), "rechnung"),
      ]);
      // 20 % und 10 % ergeben zusammen 3,02 € Steuer auf 20,16 € netto.
      const euer = await reports.euerForYear(2026);
      expect(euer.gewinn).toBe(1_159);
      expect(euer.monthly.einnahmen[10]).toBe(1_008);
    });

    it(`${kr}/${mode}: Zeile 13 umfasst die EU-Leistung samt Steuer und lässt Inlandsumsätze außen vor`, async () => {
      await reset(kr, mode, true);
      await importieren(kr, [
        rechnung,
        buchung("teilzahlung", "2026-11-02", satz(a.bank, a.forderungen, 6_000), "rechnung"),
        buchung("rueckzahlung", "2026-12-03", satz(a.forderungen, a.bank, 1_200), "rechnung"),
        buchung("gemischt", "2026-12-04", [
          { account: a.bank, debit: 1_600, credit: 0 },
          { account: a.erloeseSonder.eu_sonstige, debit: 0, credit: 1_000 },
          { account: eu, debit: 0, credit: 200 },
          { account: a.erloeseSonder.kleinunternehmer, debit: 0, credit: 400 },
        ]),
      ]);
      const { euerYear } = await import("../jahreserklaerung/index.ts");
      const euer = await euerYear(2026);
      expect(euer.gewinn).toBe(6_400);
      expect(euer.figures).toMatchObject({ kleinunternehmer: 6_400, kleinunternehmerAbzuege: 6_000 });
      expect((await reports.gesamtumsatzForYear(2026)).included).toBe(0);
    });

    it.each([false, true])(`${kr}/${mode}: Umsatzrendite der Form 43 ohne ausgewiesene EU-Umsatzsteuer (Kleinunternehmer %s)`, async (ku) => {
      await reset(kr, mode, ku);
      await importieren(kr, [
        rechnung,
        buchung("teilzahlung", "2026-11-02", satz(a.bank, a.forderungen, 6_000), "rechnung"),
        buchung("gebuehren", "2026-11-03", satz(a.nebenkostenGeldverkehr, a.bank, 1_000)),
      ]);
      const zeitraum = { von: "2026-01-01", bis: "2026-12-31" };
      const bwa = await reports.bwaExport({ zeitraum, vergleich: "keiner", leer: false }, "2027-01-01");
      expect(bwa.zeilen.find((z) => z.key === "gewinnEuer")?.betrag).toBe(5_000);
      expect(bwa.kennzahlen.zeitraum.find((z) => z.key === "umsatzrendite")?.wert).toBe(8_000);
      expect(bwa.nachweis.find((z) => z.key === "erloese")?.posten).toMatchObject([{ konto: a.erloeseSonder.eu_sonstige, betrag: 5_000 }]);
      expect(bwa.nachweis.find((z) => z.key === "umsatzsteuer")?.posten).toMatchObject([{ konto: eu, betrag: 1_000 }]);
    });

    it(`${kr}/ist: Teilzahlung über Geldtransit zählt die Umsatzsteuer trotz Umbuchung nur einmal`, async () => {
      await reset(kr, "ist");
      // DATEV EÜR 2026, SKR03 S. 8 und SKR04 S. 11: vom Sammelkonto „nicht fällig“ auf „Umsatzsteuer 19 %“.
      const nichtFaellig = kr === "SKR03" ? "1760" : "3810";
      await importieren(kr, [
        buchung("rechnung", "2026-10-01", [
          { account: a.forderungen, debit: 11_900, credit: 0 },
          { account: a.erloese[1900], debit: 0, credit: 10_000 },
          { account: nichtFaellig, debit: 0, credit: 1_900 },
        ]),
        buchung("teilzahlung", "2026-11-02", [...satz(a.geldtransit, a.forderungen, 5_950), ...satz(nichtFaellig, a.ust[1900], 950)], "rechnung"),
        buchung("auszahlung", "2026-11-03", satz(a.bank, a.geldtransit, 5_950)),
      ]);
      const { zeilen } = await reports.euerAbgleich(2026);
      expect(zeilen.find((z) => z.posten === "EÜR: Gewinn nach der DATEV-Formel")).toMatchObject({ journal: 5_950, quelle: 5_950 });
      const euer = await reports.euerForYear(2026);
      expect(euer.einnahmen.find((z) => z.key === "vereinnahmteUst")?.amount).toBe(950);
      expect(euer.monthly.einnahmen[10]).toBe(5_000);
    });
  }

  /*
   * Die Kanzlei bucht die Steuer eigens vom Sammelkonto „nicht fällig“ auf „Umsatzsteuer 19 %“ um. Dabei fließt kein Geld: Die Steuer
   * zählt im Zeitpunkt der Vereinnahmung (Anleitung zur Anlage EÜR 2026, Zeile 17), bei Ist wie bei Soll, gleich, wann umgebucht wird.
   */
  describe.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("%s/%s: Umbuchung der Umsatzsteuer als eigene Buchung", (kr, mode) => {
    const a = ACCOUNTS[kr];
    const nichtFaellig = kr === "SKR03" ? "1760" : "3810";
    const rechnungMitSteuerAuf = (konto: string) =>
      buchung("rechnung", "2026-10-01", [
        { account: a.forderungen, debit: 11_900, credit: 0 },
        { account: a.erloese[1900], debit: 0, credit: 10_000 },
        { account: konto, debit: 0, credit: 1_900 },
      ]);
    const rate = (id: string, date: string) => buchung(id, date, satz(a.bank, a.forderungen, 5_950), "rechnung");
    const umbuchung = (id: string, date: string) => buchung(id, date, satz(nichtFaellig, a.ust[1900], 950));

    /** Gewinn und vereinnahmte Umsatzsteuer je Monat, ohne Monate mit 0; die Gegenprobe nach der DATEV-Formel stimmt */
    async function jahr(year: number) {
      const { euerAusJournal } = await import("../auswertungen/euer-journal.ts");
      const { abweichungen, euerAbgleich } = await import("../auswertungen/abgleich.ts");
      expect(abweichungen((await euerAbgleich(year)).zeilen)).toEqual([]);
      const monate = (await euerAusJournal(year)).monate.map((m, i) => [i + 1, m.zeilen.vereinnahmteUst ?? 0]);
      return { gewinn: (await reports.euerForYear(year)).gewinn, ustJeMonat: monate.filter(([, betrag]) => betrag !== 0) };
    }

    it.each([
      ["vor der Zahlung", "2026-10-31"],
      ["am Zahlungstag", "2026-11-02"],
      ["später im selben Jahr", "2026-12-31"],
      ["im Folgejahr", "2027-01-31"],
    ])("%s: Die Steuer zählt einmal, im Monat der Zahlung", async (_, date) => {
      await reset(kr, mode);
      await importieren(kr, [rechnungMitSteuerAuf(nichtFaellig), rate("zahlung", "2026-11-02"), umbuchung("umbuchung", date)]);
      expect(await jahr(2026)).toEqual({ gewinn: 5_950, ustJeMonat: [[11, 950]] });
      expect(await jahr(2027)).toEqual({ gewinn: 0, ustJeMonat: [] });
    });

    it("zwei Raten in zwei Jahren, beide erst im Januar umgebucht: jede zählt in ihrem Jahr", async () => {
      await reset(kr, mode);
      await importieren(kr, [
        rechnungMitSteuerAuf(nichtFaellig),
        rate("rate-1", "2026-12-30"),
        rate("rate-2", "2027-01-15"),
        umbuchung("umbuchung-1", "2027-01-31"),
        umbuchung("umbuchung-2", "2027-01-31"),
      ]);
      expect(await jahr(2026)).toEqual({ gewinn: 5_950, ustJeMonat: [[12, 950]] });
      expect(await jahr(2027)).toEqual({ gewinn: 5_950, ustJeMonat: [[1, 950]] });
    });

    it("Umbuchung in einer Sammelbuchung ohne Geld: Die Steuer zählt einmal, das Übrige wie sonst", async () => {
      await reset(kr, mode);
      const privatBezahlt = satz(a.nebenkostenGeldverkehr, a.privateinlagen, 1_000);
      await importieren(kr, [
        rechnungMitSteuerAuf(nichtFaellig),
        rate("zahlung", "2026-11-02"),
        buchung("sammelbuchung", "2026-11-30", [...satz(nichtFaellig, a.ust[1900], 950), ...privatBezahlt]),
      ]);
      expect(await jahr(2026)).toEqual({ gewinn: 4_950, ustJeMonat: [[11, 950]] });
    });

    /*
     * Auch ohne Geldkonto zählt die Steuer auf dem Sammelkonto mit der Einnahme, die spätere Umbuchung ändert nichts mehr: 59,50 € sind
     * vereinnahmt (§ 11 Abs. 1 Satz 1 EStG), 9,50 € davon Umsatzsteuer; bei der unentgeltlichen Wertabgabe zählt sie mit ihrer
     * Entstehung (Anleitung zur Anlage EÜR 2026, Zeile 17).
     */
    it.each([
      ["Verkauf über Geldtransit", a.geldtransit, a.erloese[1900], nichtFaellig],
      ["Verkauf auf ein privates Konto", a.privatentnahmen, a.erloese[1900], nichtFaellig],
      ["Schlussrechnung aus einer Anzahlung", a.erhalteneAnzahlungen, a.erloese[1900], nichtFaellig],
      ["Unentgeltliche Wertabgabe", a.privatentnahmen, kr === "SKR03" ? "8910" : "4620", kr === "SKR03" ? "1770" : "3800"],
    ])("%s ohne Geldkonto: Die Steuer zählt mit der Einnahme, nicht mit der Umbuchung", async (_, gegenkonto, erloes, sammelkonto) => {
      await reset(kr, mode);
      await importieren(kr, [
        buchung("einnahme", "2026-11-02", [
          { account: gegenkonto, debit: 5_950, credit: 0 },
          { account: erloes, debit: 0, credit: 5_000 },
          { account: sammelkonto, debit: 0, credit: 950 },
        ]),
        buchung("umbuchung", "2026-12-31", satz(sammelkonto, a.ust[1900], 950)),
      ]);
      expect(await jahr(2026)).toEqual({ gewinn: 5_950, ustJeMonat: [[11, 950]] });
    });

    /*
     * Aufzuteilende Vorsteuer (SKR03 1566, SKR04 1416) hat keine Zeile in der EÜR, erst die Umbuchung bringt den abziehbaren Teil hinein.
     * Gezahlt sind 119,00 €, alles Betriebsausgabe (§ 11 Abs. 2 Satz 1 EStG), gleich, wie die Kanzlei die 19,00 € aufteilt.
     */
    it.each([
      ["voll abziehbar", 1_900],
      ["zu 10,00 € abziehbar, 9,00 € Aufwand", 1_000],
    ])("Aufzuteilende Vorsteuer aus einem bezahlten Einkauf (%s): Ausgabe bleibt 119,00 €", async (_, abziehbar) => {
      await reset(kr, mode);
      const aufzuteilen = kr === "SKR03" ? "1566" : "1416";
      await importieren(kr, [
        buchung("einkauf", "2026-05-04", [
          { account: a.nebenkostenGeldverkehr, debit: 10_000, credit: 0 },
          { account: aufzuteilen, debit: 1_900, credit: 0 },
          { account: a.bank, debit: 0, credit: 11_900 },
        ]),
        buchung("abziehbar", "2026-12-31", satz(a.vorsteuer[1900], aufzuteilen, abziehbar)),
        ...(abziehbar < 1_900 ? [buchung("nicht-abziehbar", "2026-12-31", satz(a.nebenkostenGeldverkehr, aufzuteilen, 1_900 - abziehbar))] : []),
      ]);
      expect((await jahr(2026)).gewinn).toBe(-11_900);
    });

    it("Unrichtig ausgewiesene Steuer (Kz 69) umgebucht und dem Kunden erstattet: Es bleiben 100,00 €", async () => {
      await reset(kr, mode);
      const kz69 = kr === "SKR03" ? "1783" : "3851";
      await importieren(kr, [
        buchung("verkauf", "2026-05-04", [
          { account: a.bank, debit: 11_900, credit: 0 },
          { account: a.erloese[1900], debit: 0, credit: 10_000 },
          { account: a.ust[1900], debit: 0, credit: 1_900 },
        ]),
        buchung("umbuchung", "2026-06-30", satz(a.ust[1900], kz69, 1_900)),
        buchung("erstattung", "2026-07-15", satz(kz69, a.bank, 1_900)),
      ]);
      expect(await jahr(2026)).toEqual({
        gewinn: 10_000,
        ustJeMonat: [
          [5, 1_900],
          [6, -1_900],
        ],
      });
    });

    /* Es fließt kein Geld, also zählt auch keine Seite allein. */
    it.each(
      kr === "SKR03"
        ? [
            ["Nicht fällige auf unrichtig ausgewiesene Steuer (Kz 69)", nichtFaellig, "1783"],
            ["Berichtigung nach § 15a UStG", "1556", "1576"],
            ["Berichtigung nach § 15a UStG aus Vorsteuer nach § 13b", "1577", "1557"],
          ]
        : [
            ["Nicht fällige auf unrichtig ausgewiesene Steuer (Kz 69)", nichtFaellig, "3851"],
            ["Berichtigung nach § 15a UStG", "1396", "1406"],
            ["Berichtigung nach § 15a UStG aus Vorsteuer nach § 13b", "1407", "1397"],
          ],
    )("%s: Die Umbuchung ändert den Gewinn nicht", async (_, soll, haben) => {
      await reset(kr, mode);
      await importieren(kr, [buchung("steuer", "2026-12-31", satz(soll, haben, 1_900))]);
      expect((await jahr(2026)).gewinn).toBe(0);
    });

    /* „Abziehbare Vorsteuer“ hat nur mit ihrem Schlüssel eine Zeile in der EÜR (isLegacyLineOnNewInputTaxAccount). */
    it("Berichtigung nach § 15a UStG auf „Abziehbare Vorsteuer“ mit eigenem Satz: Die Umbuchung ändert den Gewinn nicht", async () => {
      await reset(kr, mode);
      const [soll, haben] = satz(a.vorsteuer.custom, kr === "SKR03" ? "1556" : "1396", 1_900);
      await importieren(kr, [buchung("steuer", "2026-12-31", [{ ...soll!, taxCode: "VStAndere" }, haben!])]);
      expect((await jahr(2026)).gewinn).toBe(0);
    });

    it("BWA (Form 43) und ihr Kontennachweis nennen die Steuer einmal", async () => {
      await reset(kr, mode);
      await importieren(kr, [rechnungMitSteuerAuf(nichtFaellig), rate("zahlung", "2026-11-02"), umbuchung("umbuchung", "2026-11-30")]);
      const bwa = await reports.bwaExport({ zeitraum: { von: "2026-11-01", bis: "2026-11-30" }, vergleich: "keiner", leer: false }, "2027-01-01");
      expect(bwa.zeilen.find((z) => z.key === "umsatzsteuer")?.betrag).toBe(950);
      expect(bwa.nachweis.find((z) => z.key === "umsatzsteuer")?.posten.reduce((summe, p) => summe + p.betrag, 0)).toBe(950);
    });

    it("Umbuchung auf die Steuer eines anderen EU-Landes ändert die Zeile, nicht den Gewinn", async () => {
      await reset(kr, mode);
      const eu = kr === "SKR03" ? "1767" : "3817";
      await importieren(kr, [rechnungMitSteuerAuf(a.ust[1900]), rate("zahlung", "2026-11-02"), buchung("umbuchung", "2026-12-31", satz(a.ust[1900], eu, 950))]);
      expect((await jahr(2026)).gewinn).toBe(5_950);
      const { einnahmen } = await reports.euerForYear(2026);
      expect(einnahmen.filter((z) => z.amount !== 0).map((z) => [z.key, z.amount])).toEqual([
        ["einnahmenSteuerpflichtig", 5_000],
        ["einnahmenSteuerfrei", 950],
      ]);
    });
  });
});
