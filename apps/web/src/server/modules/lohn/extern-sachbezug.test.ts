import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { EmployeeInput } from "./employees.ts";

/*
 * Sachbezug Dienstwagen und steuerfreier Fahrtkostenzuschuss in der externen Abrechnung mit Postgres (#3052): Buchung
 * mit Umsatzsteuer, Voranmeldung im Monat bei Ist und Soll, Storno samt Steuer, Kleinunternehmer, EÜR, Datenbank.
 * Erfundene Beträge wie in packages/core/src/lohn-extern.test.ts.
 */

const GGF: EmployeeInput = {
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
  monatsgehalt: 3000_00,
  krankenversicherung: "gesetzlich",
  zusatzbeitrag: 290,
  kinderlosenzuschlag: true,
  statusfeststellung: "versicherungsfrei",
  eintritt: "2024-01-01",
  iban: "DE89 3704 0044 0532 0130 00",
};

const ANGESTELLT: EmployeeInput = {
  ...GGF,
  vorname: "Max",
  nachname: "Beispiel",
  steuerId: "47291830467",
  konfession: null,
  art: "beschaeftigt",
  monatsgehalt: 3250_00,
  zusatzbeitrag: 310,
  krankenkasse: "Techniker Krankenkasse",
  krankenkasseBetriebsnummer: "15027365",
  kinderlosenzuschlag: false,
  kinderUnter25: 4,
  u1Satz: 160,
  u2Satz: 44,
  personengruppe: "101",
  beitragsgruppen: "1111",
  taetigkeitsschluessel: "431143111",
  svNummer: "12120480m123",
  statusfeststellung: "",
};

/** Gesellschafter-Geschäftsführerin mit Dienstwagen: 3.000 € Barlohn, Sachbezug 507,50 € im Brutto */
const DIENSTWAGEN = {
  monat: "2026-11",
  bezug: "laufend" as const,
  brutto: 3507_50,
  sachbezugKfz: 507_50,
  lohnsteuer: 700_00,
  auszahlung: 2300_00,
};

/** Angestellter mit Dienstwagen und Jobticket-Zuschuss */
const MIT_JOBTICKET = {
  monat: "2026-11",
  bezug: "laufend" as const,
  brutto: 3599_00,
  sachbezugKfz: 300_00,
  fahrtkostenzuschuss: 49_00,
  lohnsteuer: 352_16,
  svArbeitnehmer: 650_81,
  svArbeitgeber: 690_40,
  auszahlung: 2296_03,
};

const PDF = { bytes: new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"), filename: "Lohnabrechnung 11-2026.pdf" };

describe.skipIf(!testDatabaseUrl)("Sachbezug in der externen Abrechnung (Postgres)", () => {
  let lohn: typeof import("./index.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let auswertungen: typeof import("../auswertungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const november = { year: 2026, month: 11 };

  beforeAll(async () => {
    sql = await setupTestDb();
    lohn = await import("./index.ts");
    vat = await import("../umsatzsteuer/index.ts");
    reports = await import("../auswertungen/reports.ts");
    auswertungen = await import("../auswertungen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(rechtsform: "gmbh" | "einzelunternehmen", kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", kleinunternehmer = false) {
    // Mit dem Audit-Log: Den Kleinunternehmer im Verlauf liest Haben aus dem Protokoll der Firmendaten
    await leeren(
      sql,
    )`truncate vat_return_submissions, vat_returns, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings,
      external_payslip_cancellations, external_payslips, payslip_cancellations, payslips, payroll_runs, employees, company, audit_log, audit_chain cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, kleinunternehmer)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, ${rechtsform}, ${kleinunternehmer})`;
  }

  async function zeilen(sourceId: string) {
    const entries = await sql<{ id: string; date: string }[]>`
      select id, date::text from journal_entries where source_type = 'lohn' and source_id = ${sourceId} order by created_at`;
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
    "GmbH, %s, %s: Sachbezug mit Umsatzsteuer in Kz 81 des Monats; der Storno nimmt Buchung und Steuer zurück",
    async (kontenrahmen, versteuerung) => {
      await firma("gmbh", kontenrahmen, versteuerung);
      const employeeId = await lohn.saveEmployee(actor, null, GGF);
      const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...DIENSTWAGEN }, PDF);
      const [gebucht] = await zeilen(id);
      expect(gebucht).toEqual(
        kontenrahmen === "SKR03"
          ? [
              ["4124", 3000_00, 0, null],
              ["4153", 507_50, 0, null],
              ["1740", 0, 2300_00, null],
              ["1741", 0, 700_00, null],
              ["1776", 0, 81_03, "USt19"],
              ["8611", 0, 426_47, "USt19"],
            ]
          : [
              ["6024", 3000_00, 0, null],
              ["6073", 507_50, 0, null],
              ["3720", 0, 2300_00, null],
              ["3730", 0, 700_00, null],
              ["3806", 0, 81_03, "USt19"],
              ["4947", 0, 426_47, "USt19"],
            ],
      );
      // Wie jede Voranmeldung (computeUstva): Bemessung auf volle Euro abgerundet, die Steuer daraus, 426 € × 19 % = 80,94 €
      expect(await vat.computedValues(november)).toMatchObject({ kz81: 426_00, kz83: 80_94 });
      expect(await lohn.externeAbrechnungen(employeeId)).toMatchObject([{ sachbezugKfz: 507_50, fahrtkostenzuschuss: 0, sachbezugMitUmsatzsteuer: true }]);
      // Gesamtumsatz (§ 19 Abs. 2 UStG): das Nettoentgelt des Sachbezugs
      expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(426_47);

      await lohn.storniereExterneAbrechnung(actor, { id, grund: "Sachbezug falsch" }, "2026-12-04");
      const [, storno] = await zeilen(id);
      expect(storno!.map(([konto, soll, haben, schluessel]) => [konto, haben, soll, schluessel]).sort()).toEqual([...gebucht!].sort());
      expect(await vat.computedValues(november)).toMatchObject({ kz81: 0, kz83: 0 });
      expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(0);
    },
  );

  it("gemeldeter Monat: Haben bucht trotzdem, der Abgleich im Journal zeigt die gesendete Voranmeldung als abweichend", async () => {
    await firma("gmbh", "SKR03", "soll");
    const gesendet = { ...november, ...(await vat.computedValues(november)), status: "sent", source: "berechnet", sent_at: new Date().toISOString() };
    await sql`insert into vat_returns ${sql(gesendet as never)}`;
    const employeeId = await lohn.saveEmployee(actor, null, GGF);
    await lohn.bucheExterneAbrechnung(actor, { employeeId, ...DIENSTWAGEN }, PDF);
    const abweichend = auswertungen
      .abweichungen((await auswertungen.abgleichJahr(2026, "2026-12-31")).zeilen)
      .filter((z) => z.posten.startsWith("Gesendete Voranmeldung"));
    expect(abweichend).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ zeitraum: "2026-11", posten: "Gesendete Voranmeldung, Kz 81", journal: 426_00, quelle: 0, gegen: "gesendet" }),
      ]),
    );
  });

  it("Einzelunternehmen, SKR03, Ist: Sachbezug und Jobticket; die EÜR zeigt Personalaufwand und steuerpflichtige Einnahme", async () => {
    await firma("einzelunternehmen", "SKR03", "ist");
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...MIT_JOBTICKET }, PDF);
    const [gebucht] = await zeilen(id);
    expect(gebucht).toEqual([
      ["4120", 3250_00, 0, null],
      ["4130", 690_40, 0, null],
      ["4152", 300_00, 0, null],
      ["4175", 49_00, 0, null],
      ["1740", 0, 2296_03, null],
      ["1741", 0, 352_16, null],
      ["1742", 0, 1341_21, null],
      ["1776", 0, 47_90, "USt19"],
      ["8611", 0, 252_10, "USt19"],
    ]);
    const euer = await reports.euerForYear(2026);
    const zeile = (key: string) => [...euer.einnahmen, ...euer.ausgaben].find((l) => l.key === key)?.amount ?? 0;
    // Ohne Zahlungen nur der Sachbezug: Aufwand und Einnahme mit Steuer gleichen sich aus
    expect([zeile("personal"), zeile("einnahmenSteuerpflichtig"), zeile("vereinnahmteUst")]).toEqual([300_00, 252_10, 47_90]);
  });

  it("Kleinunternehmer, SKR04: Sachbezug ohne Umsatzsteuer auf 4949, nichts in Kz 81", async () => {
    await firma("einzelunternehmen", "SKR04", "ist", true);
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...MIT_JOBTICKET }, PDF);
    const [gebucht] = await zeilen(id);
    expect(gebucht).toContainEqual(["4949", 0, 300_00, null]);
    expect(gebucht!.some(([, , , schluessel]) => schluessel !== null)).toBe(false);
    expect(await vat.computedValues(november)).toMatchObject({ kz81: 0, kz83: 0 });
    // Ohne Umsatzsteuer sagt die Rückfrage beim Storno nichts von der Voranmeldung
    expect(await lohn.externeAbrechnungen(employeeId)).toMatchObject([{ sachbezugKfz: 300_00, sachbezugMitUmsatzsteuer: false }]);
    // Der Sachbezug zählt zum Gesamtumsatz, an dem die Grenze des Kleinunternehmers hängt (§ 19 Abs. 1 und 2 UStG)
    const umsatz = await auswertungen.gesamtumsatzForYear(2026);
    expect([umsatz.included, umsatz.complete]).toEqual([300_00, true]);
    await lohn.storniereExterneAbrechnung(actor, { id, grund: "Sachbezug falsch" }, "2026-12-04");
    expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(0);
  });

  it("lehnt ab: Auszahlung ohne Abzug des Sachbezugs, Sachbezug über dem Brutto, negative Beträge", async () => {
    await firma("gmbh", "SKR03", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, GGF);
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...DIENSTWAGEN, auszahlung: 2807_50 }, PDF)).rejects.toThrow(
      /und Sachbezug Dienstwagen ergibt 2\.300,00.*die Auszahlung ist 2\.807,50/,
    );
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...DIENSTWAGEN, fahrtkostenzuschuss: 3000_01 }, PDF)).rejects.toThrow(/zusammen nicht höher/);
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...DIENSTWAGEN, sachbezugKfz: -1 }, PDF)).rejects.toThrow(/nicht negativ/);
    expect(await sql`select id from external_payslips`).toEqual([]);
  });

  it("Datenbank: Sachbezug und Zuschuss nicht negativ und zusammen höchstens das Brutto", async () => {
    await firma("gmbh", "SKR03", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, GGF);
    const einfuegen = (sachbezug: number, zuschuss: number) =>
      sql`insert into external_payslips (employee_id, year, month, bezug, art, brutto, lohnsteuer, soli, kirchensteuer, sv_arbeitnehmer,
          sv_arbeitgeber, pauschsteuer, auszahlung, sachbezug_kfz, fahrtkostenzuschuss, sha256, filename, mime_type, size)
        values (${employeeId}, 2026, 11, 'sonstig', 'ggf', 1000_00, 0, 0, 0, 0, 0, 0, 1000_00, ${sachbezug}, ${zuschuss}, 'x', 'a.pdf', 'application/pdf', 1)`;
    await expect(einfuegen(600_00, 400_01)).rejects.toThrow(/external_payslips_sachbezug/);
    await expect(einfuegen(-1, 0)).rejects.toThrow(/external_payslips_sachbezug/);
    await expect(einfuegen(0, -1)).rejects.toThrow(/external_payslips_sachbezug/);
  });
});
