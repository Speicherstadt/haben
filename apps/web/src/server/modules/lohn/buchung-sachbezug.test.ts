import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { wechseltageSetzen } from "../../db/test-protokoll.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { EmployeeInput } from "./employees.ts";

/*
 * Eigene Abrechnung mit Dienstwagen mit Postgres (#2293): Stammdaten, Entwurf, Festschreiben mit Buchung und Umsatzsteuer
 * in der Voranmeldung des Monats bei Ist und Soll, Gesamtumsatz, Storno samt Steuer, Kleinunternehmer und der Wechsel
 * dorthin und zurück mitten im Jahr. Beträge wie in
 * packages/core/src/lohn-buchung.test.ts: 5.500 € Barlohn und 1 % von 50.000 € Listenpreis, Lohnsteuer wie für 6.000 €.
 */

const WAGEN = { listenpreis: 50_000_00, antrieb: "verbrenner" as const, entfernungKm: 0, ab: "2024-01-01", bis: null };

const OHNE_WAGEN: EmployeeInput = {
  vorname: "Erika",
  nachname: "Muster",
  strasse: "Lindenweg 1",
  plz: "28195",
  ort: "Bremen",
  geburtsdatum: "1980-04-12",
  steuerId: "86095742719",
  steuerklasse: 1,
  konfession: "ev",
  art: "ggf",
  monatsgehalt: 5500_00,
  krankenversicherung: "gesetzlich",
  zusatzbeitrag: 290,
  kinderlosenzuschlag: true,
  statusfeststellung: "versicherungsfrei",
  eintritt: "2024-01-01",
  iban: "DE89 3704 0044 0532 0130 00",
};
const GGF: EmployeeInput = { ...OHNE_WAGEN, dienstwagen: WAGEN };

const MINIJOB: EmployeeInput = {
  ...GGF,
  svNummer: "12120480m123",
  kinderlosenzuschlag: false,
  statusfeststellung: "",
  vorname: "Mia",
  nachname: "Aushilfe",
  steuerId: "57549285017",
  konfession: null,
  art: "minijob",
  monatsgehalt: 603_00,
  personengruppe: "109",
  beitragsgruppen: "6500",
  u1Satz: 80,
  u2Satz: 22,
};

describe.skipIf(!testDatabaseUrl)("Lohnabrechnung mit Dienstwagen (Postgres)", () => {
  let lohn: typeof import("./index.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let auswertungen: typeof import("../auswertungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const oktober = { year: 2026, month: 10 };

  beforeAll(async () => {
    sql = await setupTestDb();
    lohn = await import("./index.ts");
    vat = await import("../umsatzsteuer/index.ts");
    auswertungen = await import("../auswertungen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", kleinunternehmer = false) {
    // Mit dem Audit-Log: Den Kleinunternehmer im Verlauf liest Haben aus dem Protokoll der Firmendaten
    await leeren(
      sql,
    )`truncate vat_return_submissions, vat_returns, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings,
      payslip_cancellations, payslips, payroll_runs, employees, company, audit_log, audit_chain cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, kleinunternehmer)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, 'gmbh', ${kleinunternehmer})`;
  }

  /** Legt den Mitarbeiter an und rechnet Oktober 2026; gibt den Entwurf zurück */
  async function entwurf(input: EmployeeInput) {
    const employeeId = await lohn.saveEmployee(actor, null, input);
    await lohn.abrechnen(actor, { ...oktober, zahltag: "2026-10-28" });
    const [p] = await sql<{ id: string }[]>`select id from payslips where employee_id = ${employeeId} and locked_at is null`;
    if (!p) throw new Error("Kein Entwurf für Oktober 2026");
    return { employeeId, payslipId: p.id };
  }

  async function festgeschrieben(input: EmployeeInput) {
    const e = await entwurf(input);
    await lohn.festschreiben(actor, { id: e.payslipId }, "2026-10-27");
    return e;
  }

  async function zeilen(payslipId: string) {
    const entries = await sql<{ id: string }[]>`
      select id from journal_entries where source_type = 'lohn' and source_id = ${payslipId} order by created_at`;
    return Promise.all(
      entries.map(async (e) =>
        (await sql`select account, debit, credit, tax_code from journal_lines where entry_id = ${e.id} order by debit desc, account`).map((l) => [
          l.account,
          l.debit,
          l.credit,
          l.tax_code,
        ]),
      ),
    );
  }

  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)(
    "GmbH, %s, %s: Festschreiben bucht den Sachbezug mit Umsatzsteuer in Kz 81 des Monats; der Storno nimmt Buchung und Steuer zurück",
    async (kontenrahmen, versteuerung) => {
      await firma(kontenrahmen, versteuerung);
      const { payslipId } = await festgeschrieben(GGF);
      const [p] = await sql`select brutto, steuer_brutto, netto, auszahlung, bestandteile from payslips where id = ${payslipId}`;
      expect(p).toMatchObject({ brutto: 6000_00, steuer_brutto: 6000_00, netto: 4594_64, auszahlung: 4094_64 });
      expect(p!.bestandteile).toMatchObject([
        { bezeichnung: "Geschäftsführergehalt", betrag: 5500_00 },
        { bezeichnung: "Dienstwagen, private Nutzung (1 %)", betrag: 500_00, sachbezug: "kfz" },
      ]);
      const [buchung] = await zeilen(payslipId);
      expect(buchung).toEqual(
        kontenrahmen === "SKR03"
          ? [
              ["4124", 5500_00, 0, null],
              ["4153", 500_00, 0, null],
              ["1740", 0, 4094_64, null],
              ["1741", 0, 1405_36, null],
              ["1776", 0, 79_83, "USt19"],
              ["8611", 0, 420_17, "USt19"],
            ]
          : [
              ["6024", 5500_00, 0, null],
              ["6073", 500_00, 0, null],
              ["3720", 0, 4094_64, null],
              ["3730", 0, 1405_36, null],
              ["3806", 0, 79_83, "USt19"],
              ["4947", 0, 420_17, "USt19"],
            ],
      );
      // Wie jede Voranmeldung: Bemessung auf volle Euro abgerundet, die Steuer daraus, 420 € × 19 % = 79,80 €
      expect(await vat.computedValues(oktober)).toMatchObject({ kz81: 420_00, kz83: 79_80 });
      // Gesamtumsatz (§ 19 Abs. 2 UStG): das Nettoentgelt des Sachbezugs
      expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(420_17);

      await lohn.stornieren(actor, { id: payslipId, grund: "Listenpreis falsch" }, "2026-11-03");
      const [, storno] = await zeilen(payslipId);
      expect(storno!.map(([konto, soll, haben, schluessel]) => [konto, haben, soll, schluessel]).sort()).toEqual([...buchung!].sort());
      expect(await vat.computedValues(oktober)).toMatchObject({ kz81: 0, kz83: 0 });
      expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(0);
      // Die neue Abrechnung ist ein Entwurf mit dem Sachbezug, noch ohne Buchung
      const [neu] = await sql<{ id: string; auszahlung: number }[]>`select id, auszahlung from payslips where replaces_id = ${payslipId}`;
      expect(neu?.auszahlung).toBe(4094_64);
      expect(await zeilen(neu!.id)).toEqual([]);
      // Buchung und Gegenbuchung sind versiegelt und unverändert
      const ids = (await sql<{ id: string }[]>`select id::text from journal_entries where source_type = 'lohn' and source_id = ${payslipId}`).map((e) => e.id);
      expect(ids).toHaveLength(2);
      expect(await sql`select art, befund from haben_integrity_problems(100) where zeile = any(${[...ids, payslipId]})`).toEqual([]);
    },
  );

  it.each([
    ["SKR03", "8614"],
    ["SKR04", "4949"],
  ] as const)("Kleinunternehmer, %s: Sachbezug ohne Umsatzsteuer auf %s, nichts in Kz 81, aber im Gesamtumsatz", async (kontenrahmen, konto) => {
    await firma(kontenrahmen, "ist", true);
    const { payslipId } = await festgeschrieben(GGF);
    const [buchung] = await zeilen(payslipId);
    expect(buchung).toContainEqual([konto, 0, 500_00, null]);
    expect(buchung!.some(([, , , schluessel]) => schluessel !== null)).toBe(false);
    expect(await vat.computedValues(oktober)).toMatchObject({ kz81: 0, kz83: 0 });
    // Der Sachbezug zählt zum Gesamtumsatz, an dem die Grenze des Kleinunternehmers hängt (§ 19 Abs. 1 und 2 UStG)
    expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(500_00);
    await lohn.stornieren(actor, { id: payslipId, grund: "Listenpreis falsch" }, "2026-11-03");
    expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(0);
  });

  // Eingeschaltet gilt § 19 UStG ab dem 1. Januar, auch wenn es später gespeichert ist (§ 19 Abs. 1 Satz 1 UStG, #2938);
  // ausgeschaltet gilt die Regelbesteuerung ab ihrem Tag, die Monate davor bleiben steuerfrei (Abschn. 19.1 Abs. 2 Satz 3 UStAE)
  it.each([
    { fall: "am 10.02. eingeschaltet, Januar danach", ab: ["2025-01-01", "2026-02-10"], year: 2026, month: 1, heute: "2026-02-12", mitSteuer: false },
    { fall: "am 10.02. eingeschaltet, Dezember davor", ab: ["2025-01-01", "2026-02-10"], year: 2025, month: 12, heute: "2026-02-12", mitSteuer: true },
    { fall: "am 15.08. ausgeschaltet, Juli danach", ab: ["2026-08-15"], year: 2026, month: 7, heute: "2026-08-20", mitSteuer: false },
    { fall: "am 15.08. ausgeschaltet, August", ab: ["2026-08-15"], year: 2026, month: 8, heute: "2026-08-28", mitSteuer: true },
  ])("Wechsel im Jahr, $fall: Umsatzsteuer $mitSteuer", async ({ ab, year, month, heute, mitSteuer }) => {
    // Kleinunternehmer seit 2024, mit jedem Tag in `ab` wechselt der Stand
    await firma("SKR03", "soll", true);
    for (const _ of ab) await sql`update company set kleinunternehmer = not kleinunternehmer where id = 1`;
    const verlauf = await sql<{ id: number; kleinunternehmer: boolean }[]>`select id::int, kleinunternehmer from kleinunternehmer_changes order by id`;
    expect(verlauf.map((v) => v.kleinunternehmer)).toEqual([true, false, true].slice(0, ab.length + 1));
    await wechseltageSetzen(sql, Object.fromEntries(verlauf.map(({ id }, i) => [id, ["2024-01-01", ...ab][i]!])));

    await lohn.saveEmployee(actor, null, GGF);
    await lohn.abrechnen(actor, { year, month, zahltag: heute });
    const [p] = await sql<{ id: string }[]>`select id from payslips where locked_at is null`;
    await lohn.festschreiben(actor, { id: p!.id }, heute);
    const [buchung] = await zeilen(p!.id);
    expect(buchung!.filter(([konto, , , schluessel]) => schluessel !== null || konto === "8614")).toEqual(
      mitSteuer
        ? [
            ["1776", 0, 79_83, "USt19"],
            ["8611", 0, 420_17, "USt19"],
          ]
        : [["8614", 0, 500_00, null]],
    );
    expect(await vat.computedValues({ year, month })).toMatchObject(mitSteuer ? { kz81: 420_00, kz83: 79_80 } : { kz81: 0, kz83: 0 });
  });

  it("ein abweichendes Entgelt im Entwurf ist der Barlohn des Monats; der Sachbezug kommt aus den Stammdaten hinzu", async () => {
    await firma("SKR03", "soll");
    const { payslipId } = await entwurf(GGF);
    await lohn.entwurfNeuBerechnen(actor, { id: payslipId, entgelt: 6000_00 });
    expect(await sql`select brutto from payslips where id = ${payslipId}`).toEqual([{ brutto: 6500_00 }]);
    // Festschreiben rechnet mit dem Barlohn nach, nicht mit dem Brutto samt Sachbezug
    await lohn.festschreiben(actor, { id: payslipId }, "2026-10-27");
    const [buchung] = await zeilen(payslipId);
    expect(buchung!.slice(0, 2)).toEqual([
      ["4124", 6000_00, 0, null],
      ["4153", 500_00, 0, null],
    ]);
  });

  it("ohne Dienstwagen bleibt alles wie bisher: kein Schlüssel im festgehaltenen Stand, keine Umsatzsteuer", async () => {
    await firma("SKR03", "soll");
    const { payslipId } = await festgeschrieben(OHNE_WAGEN);
    // Ein Entwurf aus der Zeit vor dem Dienstwagen hat den Schlüssel auch nicht und gilt deshalb nicht als veraltet
    expect(
      await sql`select mitarbeiter -> 'lohn' ? 'dienstwagen' as schluessel, brutto, netto = auszahlung as voll from payslips where id = ${payslipId}`,
    ).toEqual([{ schluessel: false, brutto: 5500_00, voll: true }]);
    const [buchung] = await zeilen(payslipId);
    expect(buchung!.every(([, , , schluessel]) => schluessel === null)).toBe(true);
    expect(buchung![0]).toEqual(["4124", 5500_00, 0, null]);
  });

  it("ein nachträglich eingetragener Dienstwagen macht den Entwurf veraltet; neu berechnet enthält er den Sachbezug", async () => {
    await firma("SKR03", "soll");
    const { employeeId, payslipId } = await entwurf(OHNE_WAGEN);
    await lohn.saveEmployee(actor, employeeId, GGF);
    await expect(lohn.festschreiben(actor, { id: payslipId }, "2026-10-27")).rejects.toThrow(/Stammdaten haben sich seit dem Entwurf geändert/);
    await lohn.entwurfNeuBerechnen(actor, { id: payslipId });
    expect(await sql`select brutto, auszahlung from payslips where id = ${payslipId}`).toEqual([{ brutto: 6000_00, auszahlung: 4094_64 }]);
    await lohn.festschreiben(actor, { id: payslipId }, "2026-10-27");
    // Ohne Dienstwagen gespeichert, fehlt er wieder
    await lohn.saveEmployee(actor, employeeId, OHNE_WAGEN);
    expect(await sql`select dienstwagen from employees where id = ${employeeId}`).toEqual([{ dienstwagen: null }]);
  });

  it("Entgeltabrechnung und Lohnkonto weisen den Sachbezug aus; ein Storno steht negativ im Lohnkonto", async () => {
    await firma("SKR03", "soll");
    // 1 % und 20 km × 0,03 % von 50.000 €: 500 € + 300 €
    const { employeeId, payslipId } = await festgeschrieben({ ...GGF, dienstwagen: { ...WAGEN, entfernungKm: 20 } });
    const { abrechnungDokument } = await import("./abrechnung-pdf.ts");
    const { getPayslip } = await import("./payroll.ts");
    const d = await abrechnungDokument((await getPayslip(payslipId))!, { entwurf: false, heute: "2026-10-27" });
    // § 1 Abs. 2 Nr. 6 und 7 EntgBV: der Sachbezug geht nach dem Netto ab, einen Zuschuss gibt es nicht
    expect(d.betraege).toMatchObject({ brutto: 6300_00, sachbezug: 800_00, zuschuss: 0 });
    expect(d.betraege.auszahlung).toBe(d.betraege.netto - 800_00);
    const datei = await lohn.abrechnungDatei(payslipId, "2026-10-27");
    expect(Buffer.from(datei!.data).toString("latin1").slice(0, 5)).toBe("%PDF-");

    // § 4 Abs. 2 Nr. 3 LStDV: Arbeitslohn getrennt nach Barlohn und Sachbezügen
    const betraege = async () => (await lohn.lohnkontoDesJahres(employeeId, 2026))!.konto;
    expect((await betraege()).zeilen.map((z) => [z.storno, z.brutto, z.sachbezug])).toEqual([[false, 6300_00, 800_00]]);
    await lohn.stornieren(actor, { id: payslipId, grund: "Entfernung falsch" }, "2026-11-03");
    const konto = await betraege();
    expect(konto.zeilen.map((z) => [z.storno, z.brutto, z.sachbezug])).toEqual([
      [false, 6300_00, 800_00],
      [true, -6300_00, -800_00],
    ]);
    expect(konto.summe).toMatchObject({ brutto: 0, sachbezug: 0 });
    const csv = await lohn.lohnkontoDatei(employeeId, 2026, "csv", "2026-11-05");
    expect(csv?.format === "csv" && csv.csv).toContain(";6300,00;800,00;6300,00;");
  });

  it("die Vorschau des Monats nennt neben Brutto und Netto die Auszahlung ohne den Sachbezug", async () => {
    await firma("SKR03", "soll");
    await lohn.saveEmployee(actor, null, GGF);
    const { zeilen: monat } = await lohn.monatsuebersicht(2026, 10);
    expect(monat[0]?.vorschau).toEqual({ ok: true, brutto: 6000_00, netto: 4594_64, auszahlung: 4094_64 });
  });

  it("ohne Dienstwagen: kein Sachbezug in Entgeltabrechnung und Lohnkonto", async () => {
    await firma("SKR03", "soll");
    const { employeeId, payslipId } = await festgeschrieben(OHNE_WAGEN);
    const { abrechnungDokument } = await import("./abrechnung-pdf.ts");
    const { getPayslip } = await import("./payroll.ts");
    const d = await abrechnungDokument((await getPayslip(payslipId))!, { entwurf: false, heute: "2026-10-27" });
    expect(d.betraege).toMatchObject({ brutto: 5500_00, sachbezug: 0, zuschuss: 0 });
    expect((await lohn.lohnkontoDesJahres(employeeId, 2026))!.konto.summe).toMatchObject({ brutto: 5500_00, sachbezug: 0 });
  });

  it("Lohnsteuer-Anmeldung und Lohnsteuerbescheinigung lesen die Abrechnung und enthalten den Sachbezug", async () => {
    await firma("SKR03", "soll");
    // Eintritt und Austritt im Oktober: Das Lohnkonto ist mit dem einen Monat abzuschließen
    await festgeschrieben({ ...GGF, eintritt: "2026-10-01", austritt: "2026-10-31" });
    // Lohnsteuer aus 6.000 €: 5.500 € Barlohn und 500 € Sachbezug; eine eigene Kennzahl hat der Sachbezug nicht
    const { kennzahlen } = await lohn.lstaOverview({ year: 2026, zeitraum: 10 }, "2026-11-05");
    expect(kennzahlen?.kz42).toEqual({ vorjahr: 0, lfdJahr: 1289_33, folgejahr: 0 });
    // Zeile 3: der Bruttoarbeitslohn samt Sachbezug
    const [m] = (await lohn.lstbUebersicht(2026, "2026-11-05")).mitarbeiter;
    expect(m?.ergebnis).toMatchObject({ status: "bereit", werte: { bruttoarbeitslohn: 6000_00, lohnsteuer: 1289_33 } });
  });

  it("gemeldeter Monat: Festschreiben und Storno buchen trotzdem, der Abgleich im Journal zeigt die gesendete Voranmeldung als abweichend", async () => {
    await firma("SKR03", "soll");
    const melden = async () => {
      await leeren(sql)`truncate vat_return_submissions, vat_returns cascade`;
      const gesendet = { ...oktober, ...(await vat.computedValues(oktober)), status: "sent", source: "berechnet", sent_at: new Date().toISOString() };
      await sql`insert into vat_returns ${sql(gesendet as never)}`;
    };
    const kz81 = async () =>
      auswertungen
        .abweichungen((await auswertungen.abgleichJahr(2026, "2026-12-31")).zeilen)
        .find((z) => z.zeitraum === "2026-10" && z.posten === "Gesendete Voranmeldung, Kz 81");
    await melden();
    const { payslipId } = await festgeschrieben(GGF);
    expect(await kz81()).toMatchObject({ journal: 420_00, quelle: 0, gegen: "gesendet" });
    // Berichtigt gemeldet stimmt es wieder; der Storno danach weicht in die andere Richtung ab
    await melden();
    expect(await kz81()).toBeUndefined();
    await lohn.stornieren(actor, { id: payslipId, grund: "Listenpreis falsch" }, "2026-11-03");
    expect(await kz81()).toMatchObject({ journal: 0, quelle: 420_00, gegen: "gesendet" });
  });

  it("Elektroauto und Dienstwagen im Minijob: kein Entwurf, der Grund steht in der Meldung", async () => {
    await firma("SKR03", "soll");
    await lohn.saveEmployee(actor, null, { ...GGF, dienstwagen: { ...WAGEN, antrieb: "elektro" } });
    await lohn.saveEmployee(actor, null, MINIJOB);
    const r = await lohn.abrechnen(actor, { ...oktober, zahltag: "2026-10-28" });
    expect(r.angelegt).toBe(0);
    expect(r.fehler).toEqual([
      { name: "Erika Muster", meldung: expect.stringContaining("Elektro- oder Hybridfahrzeug") },
      { name: "Mia Aushilfe", meldung: expect.stringContaining("Dienstwagen im Minijob") },
    ]);
  });

  it("lehnt ungültige Angaben zum Dienstwagen beim Speichern ab", async () => {
    await firma("SKR03", "soll");
    for (const dienstwagen of [
      { ...WAGEN, listenpreis: 0 },
      // Abgerundet auf volle 100 € bliebe nichts: eine Zeile mit 0,00 € auf der Entgeltabrechnung
      { ...WAGEN, listenpreis: 99_99 },
      { ...WAGEN, entfernungKm: 12.5 },
      { ...WAGEN, ab: "2026-05-01", bis: "2026-04-30" },
      { ...WAGEN, ab: "01.01.2024" },
    ]) {
      await expect(lohn.saveEmployee(actor, null, { ...GGF, dienstwagen })).rejects.toThrow();
    }
    expect(await sql`select id from employees`).toEqual([]);
    await lohn.saveEmployee(actor, null, { ...GGF, dienstwagen: { ...WAGEN, listenpreis: 100_00 } });
    expect(await sql`select dienstwagen ->> 'listenpreis' as listenpreis from employees`).toEqual([{ listenpreis: "10000" }]);
  });
});
