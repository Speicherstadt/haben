import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { EmployeeInput } from "./employees.ts";

/*
 * Extern abgerechneter Lohn mit Postgres (#2159): Buchen mit Datei, Zahlungen im Bankabgleich, Storno mit Gegenbuchung,
 * nie zugleich extern und in Haben (App und Trigger), abgeschlossenes Jahr, nur anhängbar. SKR03 und SKR04, Ist und
 * Soll, GmbH und Einzelunternehmen. Beträge wie in packages/core/src/lohn-extern.test.ts.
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
  monatsgehalt: 6000_00,
  krankenversicherung: "gesetzlich",
  zusatzbeitrag: 290,
  kinderlosenzuschlag: true,
  statusfeststellung: "versicherungsfrei",
  eintritt: "2024-01-01",
  iban: "DE89 3704 0044 0532 0130 00",
};

const ANGESTELLT: EmployeeInput = {
  steuerklasse: 1,
  geburtsdatum: "1980-04-12",
  eintritt: "2024-01-01",
  vorname: "Max",
  nachname: "Beispiel",
  art: "extern",
  monatsgehalt: 0,
  krankenkasse: "Techniker Krankenkasse",
  krankenkasseBetriebsnummer: "15027365",
};

const MINIJOB: EmployeeInput = {
  ...GGF,
  vorname: "Mia",
  nachname: "Aushilfe",
  steuerId: "57549285017",
  art: "minijob",
  monatsgehalt: 556_00,
  personengruppe: "109",
  beitragsgruppen: "6500",
  u1Satz: 80,
  u2Satz: 22,
  kinderUnter25: 0,
  kinderlosenzuschlag: false,
};

/** Abrechnung des Lohnbüros für den Angestellten im Oktober */
const OKTOBER = {
  monat: "2026-10",
  bezug: "laufend" as const,
  brutto: 3250_00,
  lohnsteuer: 352_16,
  svArbeitnehmer: 650_81,
  svArbeitgeber: 690_40,
  auszahlung: 2247_03,
};

const PDF = { bytes: new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"), filename: "Lohnabrechnung 10-2026.pdf" };

/** Kontoauszug im DKB-Format mit Ausgängen */
function dkbCsv(rows: [date: string, to: string, purpose: string, amount: string][]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Kontostand vom 30.11.2026:";"10.000,00 €"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const body = rows
    .map(([date, to, purpose, amount]) =>
      [date, date, "Gebucht", "Firma", to, purpose, amount.startsWith("-") ? "Ausgang" : "Eingang", "", amount, "", "", ""].map((c) => `"${c}"`).join(";"),
    )
    .join("\n");
  return { bytes: new TextEncoder().encode(`﻿${header}${columns}${body}\n`), filename: "auszug.csv" };
}

describe.skipIf(!testDatabaseUrl)("Extern abgerechneter Lohn (Postgres)", () => {
  let lohn: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    lohn = await import("./index.ts");
    bank = await import("../bank/index.ts");
    reports = await import("../auswertungen/reports.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(rechtsform: "gmbh" | "einzelunternehmen", kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings,
      external_payslip_cancellations, external_payslips, payslip_cancellations, payslips, payroll_runs, employees, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, ${rechtsform})`;
  }

  /** Befunde der Integritätsprüfung ohne die, die das Leeren zwischen den Tests hinterlässt */
  async function befunde() {
    const nachLeeren = ["Versiegelter Datensatz fehlt", "Zeile fehlt, steht aber im Audit-Log"];
    return (await sql<{ art: string; tabelle: string; befund: string }[]>`select art, tabelle, befund from haben_integrity_problems(1000)`).filter(
      (b) => !nachLeeren.includes(b.befund),
    );
  }

  async function buchungen(sourceId: string) {
    const entries = await sql<{ id: string; date: string; description: string; reverses_id: string | null; locked_at: Date | null }[]>`
      select id, date::text, description, reverses_id, locked_at from journal_entries where source_type = 'lohn' and source_id = ${sourceId}
      order by created_at`;
    return Promise.all(
      entries.map(async (e) => ({
        ...e,
        lines: (await sql`select account, debit, credit, tax_code from journal_lines where entry_id = ${e.id} order by debit desc, account`).map((l) => [
          l.account,
          l.debit,
          l.credit,
          l.tax_code,
        ]),
      })),
    );
  }

  it("lässt ausschließlich externe Personen aus Lohnlauf, Steuerbescheinigungen und SV-Meldungen heraus", async () => {
    await firma("gmbh", "SKR04", "soll");
    const id = await lohn.saveEmployee(actor, null, ANGESTELLT);
    await expect(lohn.saveEmployee(actor, null, { ...ANGESTELLT, monatsgehalt: 1 })).rejects.toThrow(/Monatsgehalt/);
    await expect(lohn.saveEmployee(actor, id, MINIJOB)).rejects.toThrow(/extern/);
    const lauf = { year: 2026, month: 10, zahltag: "2026-10-28" };
    await expect(lohn.abrechnen(actor, lauf)).rejects.toThrow(/extern abrechnen/);
    expect((await lohn.monatsuebersicht(2026, 10)).zeilen[0]?.vorschau).toBeNull();
    await lohn.bucheExterneAbrechnung(actor, { employeeId: id, ...OKTOBER }, PDF);
    expect((await lohn.svLohnDaten()).mitarbeiter).toEqual([]);
    expect((await lohn.lstbUebersicht(2026, "2027-01-10")).mitarbeiter).toEqual([]);
    const minijob = await lohn.saveEmployee(actor, null, MINIJOB);
    await expect(lohn.saveEmployee(actor, minijob, ANGESTELLT)).rejects.toThrow(/extern/);
    expect(await lohn.abrechnen(actor, lauf)).toEqual({ angelegt: 1, fehler: [] });
    await expect(sql`update payslips set employee_id = ${id}, month = 11 where employee_id = ${minijob}`).rejects.toThrow(/nur extern/);
    expect(await sql`select employee_id from payslips`).toEqual([{ employee_id: minijob }]);
  });

  it("GmbH, SKR04, Soll: bucht die Abrechnung des Lohnbüros am Monatsende mit Datei; Zahlungen gleichen die Verbindlichkeiten aus", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF);
    const [entry] = await buchungen(id);
    expect(entry).toMatchObject({ date: "2026-10-31", description: "Lohn Oktober 2026 · Max Beispiel (extern abgerechnet)", reverses_id: null });
    expect(entry!.locked_at).not.toBeNull();
    expect(entry!.lines).toEqual([
      ["6020", 3250_00, 0, null],
      ["6110", 690_40, 0, null],
      ["3720", 0, 2247_03, null],
      ["3730", 0, 352_16, null],
      ["3740", 0, 1341_21, null],
    ]);
    expect(await lohn.externeAbrechnungDatei(id)).toMatchObject({ filename: "Lohnabrechnung 10-2026.pdf", mimeType: "application/pdf" });
    expect(await sql`select action from audit_log where table_name = 'external_payslips' and row_id = ${id}`).toEqual([{ action: "INSERT" }]);

    await bank.importStatement(
      actor,
      dkbCsv([
        ["28.10.26", "Max Beispiel", "Gehalt 10/2026", "-2.247,03"],
        ["10.11.26", "Finanzamt Bremen", "Lohnsteuer 10/2026", "-352,16"],
        ["27.10.26", "Techniker Krankenkasse", "Beitragsnachweis 10/2026", "-1.341,21"],
      ]),
      null,
    );
    const umsatz = async (amount: number) => (await sql`select id from bank_transactions where amount = ${amount}`)[0]!.id as string;
    await bank.allocate(actor, { kind: "lohn", transactionId: await umsatz(-2247_03), amount: -2247_03 });
    await bank.allocate(actor, { kind: "lohnsteuer", transactionId: await umsatz(-352_16), amount: -352_16 });
    await bank.allocate(actor, { kind: "sozialversicherung", transactionId: await umsatz(-1341_21), amount: -1341_21 });
    const salden = await sql`select l.account, sum(l.debit - l.credit)::int as saldo from journal_lines l
      where l.account in ('3720', '3730', '3740') group by l.account order by l.account`;
    expect(salden).toEqual([
      { account: "3720", saldo: 0 },
      { account: "3730", saldo: 0 },
      { account: "3740", saldo: 0 },
    ]);
    expect(await befunde()).toEqual([]);
  });

  it("nur anhängbar: eine externe Abrechnung lässt sich weder ändern noch löschen", async () => {
    await firma("gmbh", "SKR03", "ist");
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF);
    await expect(sql`update external_payslips set brutto = 1 where id = ${id}`).rejects.toThrow();
    await expect(sql`delete from external_payslips where id = ${id}`).rejects.toThrow();
  });

  it("Storno bucht am selben Tag gegen; die Person bleibt ausschließlich extern abrechenbar", async () => {
    await firma("gmbh", "SKR03", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF);
    await lohn.storniereExterneAbrechnung(actor, { id, grund: "Falscher Monat" }, "2026-11-04");
    const [entry, storno] = await buchungen(id);
    expect(storno).toMatchObject({
      date: "2026-10-31",
      description: "Storno vom 04.11.2026: Lohn Oktober 2026 · Max Beispiel (extern abgerechnet)",
      reverses_id: entry!.id,
    });
    expect(storno!.lines).toEqual([
      ["1740", 2247_03, 0, null],
      ["1742", 1341_21, 0, null],
      ["1741", 352_16, 0, null],
      ["4120", 0, 3250_00, null],
      ["4130", 0, 690_40, null],
    ]);
    await expect(lohn.storniereExterneAbrechnung(actor, { id }, "2026-11-04")).rejects.toThrow(/schon storniert/);
    expect((await lohn.externeAbrechnungen(employeeId))[0]).toMatchObject({ id, storno: { date: "2026-11-04", reason: "Falscher Monat" } });

    await expect(lohn.abrechnen(actor, { year: 2026, month: 10, zahltag: "2026-10-28" })).rejects.toThrow(/extern abrechnen/);
    await lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF);
    expect(await befunde()).toEqual([]);
  });

  it.each([
    ["gmbh", "SKR03", "ist"],
    ["gmbh", "SKR04", "soll"],
    ["einzelunternehmen", "SKR03", "soll"],
    ["einzelunternehmen", "SKR04", "ist"],
  ] as const)("%s, %s, %s: derselbe Monat nie zugleich extern und in Haben", async (rechtsform, kontenrahmen, versteuerung) => {
    await firma(rechtsform, kontenrahmen, versteuerung);
    const employeeId = await lohn.saveEmployee(actor, null, MINIJOB);
    const andere = await lohn.saveEmployee(actor, null, { ...MINIJOB, vorname: "Lea", steuerId: "57549285017", svNummer: "12120480m124" });

    const oktober = { monat: "2026-10", bezug: "laufend" as const, brutto: 500_00, lohnsteuer: 0, auszahlung: 500_00 };
    // Entwurf in Haben sperrt den Monat für extern; Entwurf löschen gibt ihn frei
    await lohn.abrechnen(actor, { year: 2026, month: 10, zahltag: "2026-10-28" });
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...oktober }, PDF)).rejects.toThrow(/rechnet Haben selbst ab/);
    const [entwurf] = await sql<{ id: string }[]>`select id from payslips where employee_id = ${employeeId}`;
    await lohn.entwurfLoeschen(actor, entwurf!.id);
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...oktober }, PDF);

    // Monat abrechnen lässt den extern gebuchten aus; die Übersicht zeigt die externe Abrechnung
    expect(await lohn.abrechnen(actor, { year: 2026, month: 10, zahltag: "2026-10-28" })).toEqual({ angelegt: 0, fehler: [] });
    const zeilen = (await lohn.monatsuebersicht(2026, 10)).zeilen;
    expect(zeilen.find((z) => z.employee.id === employeeId)).toMatchObject({
      payslips: [],
      vorschau: null,
      extern: [{ id, bezug: "laufend", brutto: 500_00, auszahlung: 500_00 }],
    });
    expect(zeilen.find((z) => z.employee.id === andere)?.payslips).toHaveLength(1);

    // Laufender Lohn extern höchstens einmal, ein sonstiger Bezug daneben geht
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...oktober }, PDF)).rejects.toThrow(/schon extern gebucht/);
    await lohn.bucheExterneAbrechnung(actor, { employeeId, monat: "2026-10", bezug: "sonstig", brutto: 500_00, lohnsteuer: 120_00, auszahlung: 380_00 }, PDF);

    // Was an der App vorbei geschrieben wird, lehnen die Trigger ab
    const spalten = sql`run_id, year, month, zahltag, mitarbeiter, bestandteile, brutto, steuer_brutto, sv_brutto, pauschal_brutto, lohnsteuer,
      soli, kirchensteuer, sv_arbeitnehmer, sv_arbeitgeber, pauschsteuer, sv, netto, auszahlung, steuertage, sv_tage, stufe, gegenpruefen`;
    await expect(
      sql`insert into payslips (employee_id, ${spalten}) select ${employeeId}, ${spalten} from payslips where employee_id = ${andere}`,
    ).rejects.toThrow(/extern abgerechnet/);
    await expect(
      sql`insert into external_payslips (employee_id, year, month, bezug, art, brutto, lohnsteuer, soli, kirchensteuer, sv_arbeitnehmer,
          sv_arbeitgeber, pauschsteuer, auszahlung, sha256, filename, mime_type, size)
        values (${andere}, 2026, 10, 'sonstig', 'minijob', 100, 0, 0, 0, 0, 0, 0, 100, 'x', 'x.pdf', 'application/pdf', 1)`,
    ).rejects.toThrow(/Abrechnung von Haben/);
    expect(await befunde()).toEqual([]);
  });

  it("lehnt ab: Beträge, die nicht zur Auszahlung passen, ein Monat vor dem Eintritt, ein abgeschlossenes Jahr", async () => {
    await firma("gmbh", "SKR03", "ist");
    const employeeId = await lohn.saveEmployee(actor, null, { ...ANGESTELLT, eintritt: "2026-10-15" });
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER, auszahlung: 2000_00 }, PDF)).rejects.toThrow(
      /ergibt 2\.247,03.*die Auszahlung ist 2\.000,00/,
    );
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER, monat: "2026-09" }, PDF)).rejects.toThrow(/erst ab dem 15\.10\.2026/);
    await expect(
      lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, { bytes: new TextEncoder().encode("Lohn"), filename: "x.txt" }),
    ).rejects.toThrow(/PDF, PNG oder JPEG/);
    await sql`insert into year_closings (year) values (2026)`;
    await expect(lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF)).rejects.toThrow(/abgeschlossen/);
    expect(await sql`select id from external_payslips`).toEqual([]);
    expect(await sql`select id from journal_entries`).toEqual([]);
  });

  it("GmbH, SKR03, Soll: Tantieme des Gesellschafter-Geschäftsführers als sonstiger Bezug, auch nach dem Austritt", async () => {
    await firma("gmbh", "SKR03", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, { ...GGF, steuerklasse: 6, austritt: "2026-06-30" });
    const tantieme = { employeeId, monat: "2026-12", brutto: 20000_00, lohnsteuer: 7514_00, soli: 413_27, auszahlung: 12072_73 };
    await expect(lohn.bucheExterneAbrechnung(actor, { ...tantieme, bezug: "laufend" }, PDF)).rejects.toThrow(/nicht mehr beschäftigt/);
    const id = await lohn.bucheExterneAbrechnung(actor, { ...tantieme, bezug: "sonstig", notiz: "Tantieme" }, PDF);
    const [entry] = await buchungen(id);
    expect(entry).toMatchObject({ date: "2026-12-31", description: "Lohn Dezember 2026, sonstiger Bezug · Erika Muster (extern abgerechnet)" });
    expect(entry!.lines).toEqual([
      ["4124", 20000_00, 0, null],
      ["1740", 0, 12072_73, null],
      ["1741", 0, 7927_27, null],
    ]);
  });

  it("Einzelunternehmen, SKR03, Ist: Minijob extern, Zahlungen als Ausgaben für Personal in der EÜR", async () => {
    await firma("einzelunternehmen", "SKR03", "ist");
    const employeeId = await lohn.saveEmployee(actor, null, MINIJOB);
    await lohn.bucheExterneAbrechnung(
      actor,
      {
        employeeId,
        monat: "2026-10",
        bezug: "laufend",
        brutto: 556_00,
        svArbeitnehmer: 20_02,
        svArbeitgeber: 170_28,
        pauschsteuer: 11_12,
        lohnsteuer: 0,
        auszahlung: 535_98,
      },
      PDF,
    );
    await bank.importStatement(
      actor,
      dkbCsv([
        ["28.10.26", "Mia Aushilfe", "Lohn 10/2026", "-535,98"],
        ["28.10.26", "Knappschaft-Bahn-See", "Beitragsnachweis 10/2026", "-190,30"],
      ]),
      null,
    );
    const umsatz = async (amount: number) => (await sql`select id from bank_transactions where amount = ${amount}`)[0]!.id as string;
    await bank.allocate(actor, { kind: "lohn", transactionId: await umsatz(-535_98), amount: -535_98 });
    await bank.allocate(actor, { kind: "sozialversicherung", transactionId: await umsatz(-190_30), amount: -190_30 });
    const euer = await reports.euerForYear(2026);
    expect(euer.ausgaben.find((l) => l.key === "personal")?.amount).toBe(726_28);
    expect(euer.totalAusgaben).toBe(726_28);
  });

  it("Datenbank: nur „laufend“ oder „sonstig“ und eine bekannte Beschäftigungsart, sonst ginge laufender Lohn zweimal durch", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    await lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF);
    const einfuegen = (bezug: string, art: string) =>
      sql`insert into external_payslips (employee_id, year, month, bezug, art, brutto, lohnsteuer, soli, kirchensteuer, sv_arbeitnehmer,
          sv_arbeitgeber, pauschsteuer, auszahlung, sha256, filename, mime_type, size)
        values (${employeeId}, 2026, 10, ${bezug}, ${art}, 325000, 35216, 0, 0, 65081, 69040, 0, 224703, 'x', 'x.pdf', 'application/pdf', 1)`;
    await expect(einfuegen("Laufend", "beschaeftigt")).rejects.toThrow(/external_payslips_bezug/);
    await expect(einfuegen("sonstig", "angestellt")).rejects.toThrow(/external_payslips_art/);
  });

  it("nimmt nur aktive externe Lohnsteuer in die Turnusgrundlage des Folgejahres auf", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, { ...GGF, steuerklasse: 6, monatsgehalt: 0 });
    const id = await lohn.bucheExterneAbrechnung(
      actor,
      { employeeId, monat: "2026-01", bezug: "sonstig", brutto: 20000_00, lohnsteuer: 7514_00, auszahlung: 12486_00 },
      PDF,
    );
    expect((await lohn.turnusDesJahres(2027)).vorschlag?.turnus).toBe("monatlich");
    await lohn.storniereExterneAbrechnung(actor, { id }, "2026-02-02");
    expect((await lohn.turnusDesJahres(2027)).vorschlag?.turnus).toBe("jaehrlich");
  });

  it("lässt einen extern abgerechneten Minijob im betreffenden Monat aus der Ausfüllliste heraus, bis zum Storno", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, { ...MINIJOB, eintritt: "2026-10-01" });
    const id = await lohn.bucheExterneAbrechnung(
      actor,
      { employeeId, monat: "2026-10", bezug: "laufend", brutto: 500_00, lohnsteuer: 0, auszahlung: 500_00 },
      PDF,
    );
    const sv = await import("../sv-meldungen/index.ts");
    expect(await sv.ausfuellliste(2026, 10, "2026-10-31")).toMatchObject({ beitragsnachweise: [], meldungen: [] });
    expect((await sv.svFristen("2026-10-26", "2026-10-31")).map((f) => f.id)).not.toContain("svbn-2026-10-98000006");
    expect((await sv.ausfuellliste(2026, 11, "2026-11-30")).beitragsnachweise).toHaveLength(1);
    await lohn.storniereExterneAbrechnung(actor, { id }, "2026-11-02");
    const wieder = await sv.ausfuellliste(2026, 10, "2026-10-31");
    expect(wieder.beitragsnachweise).toHaveLength(1);
    expect(wieder.meldungen.length).toBeGreaterThan(0);
  });

  it("nach einem Kassenwechsel zeigt die Liquiditätsvorschau die offene externe Altbuchung mit der ursprünglichen Kasse", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    await lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF);
    await lohn.saveEmployee(actor, employeeId, { ...ANGESTELLT, krankenkasse: "Neue Kasse", krankenkasseBetriebsnummer: "12345678" });
    const v = await lohn.lohnVorschau("2026-11-02", "2026-11-30");
    expect(v.saldoSozialversicherung).toBe(1341_21);
    expect(v.anteile.find((a) => a.monat === 10 && a.herkunft === "gebucht")?.einzugsstelle).toMatchObject({
      name: "Techniker Krankenkasse",
      betriebsnummer: "15027365",
    });
  });

  it("ordnet den extern gebuchten Minijob nach einem Wechsel noch der Minijob-Zentrale zu", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, MINIJOB);
    await lohn.bucheExterneAbrechnung(
      actor,
      { employeeId, monat: "2026-10", bezug: "laufend", brutto: 500_00, lohnsteuer: 0, svArbeitgeber: 150_00, auszahlung: 500_00 },
      PDF,
    );
    await lohn.saveEmployee(actor, employeeId, GGF);
    const v = await lohn.lohnVorschau("2026-11-01", "2026-11-30");
    expect(v.anteile.find((a) => a.monat === 10)?.einzugsstelle).toMatchObject({ art: "minijob-zentrale" });
  });

  it("lässt bei einem Storno nach Jahresabschluss die externe Abrechnung und ihre Buchung unberührt", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, ANGESTELLT);
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId, ...OKTOBER }, PDF);
    await sql`insert into year_closings (year) values (2026)`;
    await expect(lohn.storniereExterneAbrechnung(actor, { id }, "2027-01-15")).rejects.toThrow(/abgeschlossen/);
    expect((await lohn.externeAbrechnungen(employeeId))[0]?.storno).toBeNull();
    expect(await buchungen(id)).toHaveLength(1);
  });

  it("Monat abrechnen und Monatsübersicht: neben einem extern gebuchten sonstigen Bezug fehlt der laufende Lohn, still übergangen wird er nicht", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, { ...GGF, vorname: "Max", nachname: "Beispiel" });
    await lohn.bucheExterneAbrechnung(
      actor,
      {
        employeeId,
        monat: "2026-10",
        bezug: "sonstig",
        brutto: 1000_00,
        lohnsteuer: 200_00,
        auszahlung: 800_00,
      },
      PDF,
    );
    const r = await lohn.abrechnen(actor, { year: 2026, month: 10, zahltag: "2026-10-28" });
    expect(r).toEqual({ angelegt: 0, fehler: [{ name: "Max Beispiel", meldung: expect.stringMatching(/laufenden Lohn .* ebenfalls extern buchen/) }] });
    const zeile = (await lohn.monatsuebersicht(2026, 10)).zeilen.find((z) => z.employee.id === employeeId)!;
    expect(zeile.laufendFehlt).toMatch(/ebenfalls extern buchen/);
    // Mit dem laufenden Lohn des Lohnbüros ist der Monat vollständig
    await lohn.bucheExterneAbrechnung(
      actor,
      { employeeId, monat: "2026-10", bezug: "laufend", brutto: 6000_00, lohnsteuer: 1500_00, auszahlung: 4500_00 },
      PDF,
    );
    expect(await lohn.abrechnen(actor, { year: 2026, month: 10, zahltag: "2026-10-28" })).toEqual({ angelegt: 0, fehler: [] });
    expect((await lohn.monatsuebersicht(2026, 10)).zeilen.find((z) => z.employee.id === employeeId)!.laufendFehlt).toBeNull();
  });

  it("Liquiditätsvorschau: der extern gebuchte Monat zählt einmal, als gebucht; ohne Monatsgehalt schreibt sie ihn fort", async () => {
    await firma("gmbh", "SKR04", "soll");
    const angestellt = await lohn.saveEmployee(actor, null, ANGESTELLT);
    const ohneGehalt = await lohn.saveEmployee(actor, null, { ...GGF, monatsgehalt: 0 });
    expect(await lohn.lohnStand()).toEqual({ gebucht: false, mitarbeiter: true });
    const id = await lohn.bucheExterneAbrechnung(actor, { employeeId: angestellt, ...OKTOBER }, PDF);
    // „Automatisch“ zählt den Lohn, sobald die Abrechnung eines Lohnbüros gebucht ist; nach ihrem Storno nicht mehr
    expect(await lohn.lohnStand()).toEqual({ gebucht: true, mitarbeiter: true });
    await lohn.storniereExterneAbrechnung(actor, { id, grund: "Falscher Monat" }, "2026-11-13");
    expect(await lohn.lohnStand()).toEqual({ gebucht: false, mitarbeiter: true });
    await lohn.bucheExterneAbrechnung(actor, { employeeId: angestellt, ...OKTOBER }, PDF);
    await lohn.bucheExterneAbrechnung(
      actor,
      { employeeId: ohneGehalt, monat: "2026-10", bezug: "laufend", brutto: 3000_00, lohnsteuer: 1012_33, auszahlung: 1987_67 },
      PDF,
    );
    const v = await lohn.lohnVorschau("2026-11-13", "2026-12-31");
    expect(v.saldo).toBe(2247_03 + 1987_67);
    expect(v.saldoLohnsteuer).toBe(352_16 + 1012_33);
    expect(v.saldoSozialversicherung).toBe(650_81 + 690_40);
    const oktober = v.anteile.filter((a) => a.jahr === 2026 && a.monat === 10);
    expect(oktober.map((a) => [a.herkunft, a.betrag, a.zahltag, a.lohnsteuer, a.sozialversicherung]).sort()).toEqual(
      [
        ["gebucht", 1987_67, "2026-10-31", 1012_33, 0],
        ["gebucht", 2247_03, "2026-10-31", 352_16, 650_81 + 690_40],
      ].sort(),
    );
    expect(oktober.find((a) => a.betrag === 1987_67)?.einzugsstelle).toBeNull();
    expect(oktober.find((a) => a.betrag === 2247_03)?.einzugsstelle).toMatchObject({ betriebsnummer: "15027365" });
    expect(v.luecken.filter((l) => l.jahr === 2026 && l.monat === 10)).toEqual([]);
    // Ohne Monatsgehalt rechnet Haben nicht; der letzte extern gebuchte laufende Lohn steht fortgeschrieben im November
    expect(v.anteile.filter((a) => a.jahr === 2026 && a.monat === 11 && a.betrag === 1987_67)).toEqual([
      expect.objectContaining({ herkunft: "fortgeschrieben", lohnsteuer: 1012_33, sozialversicherung: 0 }),
    ]);
    expect(v.luecken.filter((l) => l.grund === "unbekannt")).toEqual([]);
  });

  it("Liquiditätsvorschau: ein extern gebuchter sonstiger Bezug kommt im selben Monat des Folgejahres womöglich wieder", async () => {
    await firma("gmbh", "SKR04", "soll");
    const employeeId = await lohn.saveEmployee(actor, null, GGF);
    await lohn.bucheExterneAbrechnung(
      actor,
      { employeeId, monat: "2026-10", bezug: "sonstig", brutto: 5000_00, lohnsteuer: 1500_00, auszahlung: 3500_00, notiz: "Tantieme" },
      PDF,
    );
    const v = await lohn.lohnVorschau("2027-09-15", "2027-10-31");
    expect(v.luecken).toContainEqual({ jahr: 2027, monat: 10, grund: "sonderzahlung" });
  });
});
