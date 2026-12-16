import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";

const MIGRATIONS = fileURLToPath(new URL("../../../drizzle", import.meta.url));

// #2833: Der aktuelle Rechenkern kann Stufe C nicht mehr erzeugen. Deshalb vor dem Update die damaligen
// Monatswerte einspielen, über die echten Trigger festschreiben und über das Journal buchen.
describe.skipIf(!testDatabaseUrl)("Migration: Lohn Stufe C im Bestand (Postgres)", () => {
  let sql: postgres.Sql;
  let lohn: typeof import("../modules/lohn/index.ts");
  let sv: typeof import("../modules/sv-meldungen/index.ts");
  let abschlussModul: typeof import("../modules/jahresabschluss/index.ts");
  let vorher: Awaited<ReturnType<typeof stand>>;
  let employeeId: string;
  let zumMinijob: string;
  let zuC: string;
  let fest: string;
  let entwurf: string;
  const pdf = Buffer.from("%PDF-1.7 Gehalt Oktober 2026");
  const heute = "2026-12-01";

  async function stand() {
    return {
      mitarbeiter: await sql`select * from employees order by id`,
      abrechnungen: await sql`select * from payslips order by month, id`,
      vermerke: await sql`select * from sv_portal_filings order by id`,
      buchungen: await sql`select * from journal_entries order by id`,
      zeilen: await sql`select * from journal_lines order by id`,
      siegel: await sql`select table_name, row_id, digest from seals order by table_name, row_id`,
      kette: await sql`select seq, row_hash from audit_log order by seq`,
      letzte: await sql`select * from audit_chain`,
    };
  }

  async function migrieren(migrationsFolder: string) {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(drizzle(sql), { migrationsFolder });
  }

  /** Frische Datenbank bis vor der Sperre, der Bestand über die Trigger, dann das Update */
  beforeAll(async () => {
    await (await setupTestDb()).end();
    const name = decodeURIComponent(new URL(testDatabaseUrl!).pathname.slice(1));
    const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin`create database ${admin(name)}`;
    await admin.end();
    sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    const previous = mkdtempSync(join(tmpdir(), "haben-migrationen-"));
    try {
      cpSync(MIGRATIONS, previous, { recursive: true });
      const full = JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"));
      const idx = full.entries.findIndex((e: { tag: string }) => e.tag.endsWith("_lohn_stufe_c_bestand"));
      expect(idx).toBeGreaterThan(0);
      writeFileSync(join(previous, "meta", "_journal.json"), JSON.stringify({ ...full, entries: full.entries.slice(0, idx) }));
      await migrieren(previous);
    } finally {
      rmSync(previous, { recursive: true, force: true });
    }
    lohn = await import("../modules/lohn/index.ts");
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
       values (1, 'Nordlicht', 'Testweg 3', '28217', 'Bremen', 'test@example.com', '60/145/12345', 'HB', 'SKR04', 'soll', 'gmbh')`;
    const [e] =
      await sql`insert into employees (personalnummer, vorname, nachname, geburtsdatum, art, monatsgehalt, eintritt, krankenkasse, krankenkasse_betriebsnummer)
       values (1, 'Max', 'Beispiel', '1980-04-12', 'beschaeftigt', 400000, '2026-10-01', 'Testkasse', '12345678') returning id`;
    employeeId = e!.id;
    fest = await abrechnung(10);
    entwurf = await abrechnung(11);
    await sql`update payslips set locked_at = now(), gegengeprueft = true, pdf = ${pdf}, sha256 = ${"a".repeat(64)} where id = ${fest}`;
    await lohn.nachbuchen("test", fest);
    await wechselVorUpdate();
    const { storeFile } = await import("../storage.ts");
    const hash = await storeFile(pdf);
    await sql`insert into sv_portal_filings (gegenstand, art, titel, datum, werte, protokoll_sha256, protokoll_dateiname, protokoll_mime_type, protokoll_groesse)
      values ('beitragsnachweis:2026-10:12345678', 'beitragsnachweis', 'Oktober · Testkasse', '2026-10-22', '[]', ${hash}, 'Abgabe.pdf', 'application/pdf', ${pdf.length})`;
    vorher = await stand();
    await migrieren(MIGRATIONS);
    sv = await import("../modules/sv-meldungen/index.ts");
    abschlussModul = await import("../modules/jahresabschluss/index.ts");
  }, 180_000);

  afterAll(async () => {
    await sql?.end();
  });

  // Vor dem Update ließ sich die Beschäftigungsart nach dem Anlegen des Entwurfs noch ändern.
  async function wechselVorUpdate() {
    zuC = await lohn.saveEmployee("test", null, {
      vorname: "Elena",
      nachname: "Muster",
      geburtsdatum: "1990-01-01",
      eintritt: "2026-02-01",
      austritt: "2026-02-28",
      steuerklasse: 1,
      art: "minijob",
      monatsgehalt: 52000,
    });
    await lohn.abrechnen("test", { year: 2026, month: 2, zahltag: "2026-02-26" });
    await sql`update employees set art='beschaeftigt' where id=${zuC}`;
    const [e] = await sql`insert into employees (personalnummer,vorname,nachname,geburtsdatum,art,monatsgehalt,eintritt,austritt)
      values (3,'Jan','Test','1990-01-01','beschaeftigt',400000,'2026-02-01','2026-02-28') returning id`;
    zumMinijob = e!.id;
    await abrechnung(2, zumMinijob);
    await sql`update employees set art='minijob', monatsgehalt=52000 where id=${zumMinijob}`;
  }

  async function abrechnung(monat: number, id = employeeId) {
    const { payslipMitarbeiter } = await import("../modules/lohn/employees.ts");
    const person = payslipMitarbeiter((await lohn.getEmployee(id))!);
    const sv = {
      personengruppe: "beschaeftigt",
      bemessung: { kvPv: 400000, rvAv: 400000, arbeitnehmer: null },
      kv: { an: 29200, ag: 29200 },
      kvZusatz: { an: 6200, ag: 6200 },
      pv: { an: 7200, ag: 7200 },
      rv: { an: 37200, ag: 37200 },
      av: { an: 5200, ag: 5200 },
      umlagen: { u1: 6400, u2: 1760, insolvenzgeld: 600 },
      pauschsteuer: 0,
      arbeitnehmer: 85000,
      arbeitgeber: 93760,
    };
    const tag = `2026-${String(monat).padStart(2, "0")}-26`;
    const [lauf] =
      await sql`insert into payroll_runs (year, month, zahltag) values (2026, ${monat}, ${tag}) on conflict (year, month) do update set zahltag=excluded.zahltag returning id`;
    const [p] = await sql`insert into payslips (run_id, employee_id, year, month, zahltag, mitarbeiter, bestandteile, brutto, steuer_brutto,
      sv_brutto, pauschal_brutto, lohnsteuer, soli, kirchensteuer, sv_arbeitnehmer, sv_arbeitgeber, pauschsteuer, sv, netto, auszahlung,
      steuertage, sv_tage, stufe, gegenpruefen)
      values (${lauf!.id}, ${id}, 2026, ${monat}, ${tag}, ${JSON.stringify(person)}::jsonb, '[]', 400000, 400000, 400000, 0,
       53066, 0, 0, 85000, 93760, 0, ${JSON.stringify(sv)}::jsonb, 261934, 261934, 30, 30, 'C', true) returning id`;
    return p!.id as string;
  }

  it("erhält PDF, Lohnkonto, Buchung, Entwurf, Siegel und Audit-Kette ohne Befund", async () => {
    expect(vorher.buchungen).toHaveLength(1);
    expect(vorher.siegel.map((s) => s.table_name)).toEqual(expect.arrayContaining(["payslips", "journal_entries"]));
    expect(await stand()).toEqual(vorher);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
    expect(Buffer.from((await lohn.abrechnungDatei(fest, heute))!.data)).toEqual(pdf);
    expect((await lohn.lohnkontoDesJahres(employeeId, 2026))!.konto.zeilen).toMatchObject([{ monat: 10, brutto: 400000, netto: 261934 }]);
    expect((await lohn.monatsuebersicht(2026, 11)).zeilen[0]?.payslips[0]).toMatchObject({ id: entwurf, stufe: "C", lockedAt: null });
    expect((await lohn.lstaOverview({ year: 2026, zeitraum: 10 }, heute)).kennzahlen?.kz42.lfdJahr).toBe(53066);
    const november = await lohn.lstaOverview({ year: 2026, zeitraum: 11 }, heute);
    expect(november.issues.some((i) => i.text.includes("Entwurf"))).toBe(false);
    expect(await sv.ausfuellliste(2026, 10, heute)).toMatchObject({ meldungen: [], beitragsnachweise: [], ohneSv: [] });
    const abschluss = await abschlussModul.jahresabschluss(2026, "2027-01-10");
    expect(abschluss.issues?.filter((i) => i.tone === "fehler" && i.text.includes("Max Beispiel: Lohn"))).toEqual([]);
  });

  it("wertet die Festschreibung aus, ohne den Entwurf anzumahnen oder das Gehalt fortzuschreiben", async () => {
    const bescheinigungen = await lohn.lstbUebersicht(2026, "2027-01-10");
    expect(bescheinigungen.mitarbeiter.find((m) => m.id === employeeId)?.ergebnis).toMatchObject({
      status: "offen",
      meldung: expect.stringContaining("Für November, Dezember fehlt eine festgeschriebene Abrechnung"),
    });
    const vorschau = await lohn.lohnVorschau(heute, "2027-01-31");
    expect(vorschau.anteile.filter((a) => a.monat >= 10)).toMatchObject([
      { jahr: 2026, monat: 10, herkunft: "gebucht", betrag: 261934, einzugsstelle: { name: "Testkasse", betriebsnummer: "12345678" } },
    ]);
  });

  it("zeigt alte Abgaben und Protokolle unabhängig von der Ausfüllliste", async () => {
    const liste = await sv.ausfuellliste(2026, 10, heute);
    expect(liste.fruehereVermerke).toMatchObject([{ titel: "Oktober · Testkasse", protokollDateiname: "Abgabe.pdf" }]);
    expect((await sv.loadProtokoll(liste.fruehereVermerke[0]!.id))?.bytes).toEqual(pdf);
  });

  it("behandelt einen früheren C-Entwurf nach Wechsel zum Minijob nicht als aktive Abrechnung", async () => {
    const monat = await lohn.monatsuebersicht(2026, 2);
    expect(monat.zeilen.find((z) => z.employee.id === zumMinijob)?.vorschau).toMatchObject({ ok: true, brutto: 52000 });
  });

  it("erhält nach beiden Wechselrichtungen die alten Entwürfe und rechnet den Minijob genau einmal ab", async () => {
    const februar = { year: 2026, month: 2, zahltag: "2026-02-27" };
    expect(await lohn.abrechnen("test", februar)).toEqual({ angelegt: 1, fehler: [] });
    expect(await lohn.abrechnen("test", februar)).toEqual({ angelegt: 0, fehler: [] });
    expect(await sql`select employee_id, zahltag::text, stufe from payslips where month=2 order by zahltag, stufe`).toEqual([
      { employee_id: zuC, zahltag: "2026-02-26", stufe: "B" },
      { employee_id: zumMinijob, zahltag: "2026-02-26", stufe: "C" },
      { employee_id: zumMinijob, zahltag: "2026-02-27", stufe: "B" },
    ]);
    await expect(sql`update payslips set employee_id=${zumMinijob} where employee_id=${zuC} and month=2`).rejects.toThrow(/schon eine Abrechnung/);
    await expect(sql`update payslips set employee_id=${employeeId}, month=10 where employee_id=${zuC} and month=2`).rejects.toThrow(/schon eine Abrechnung/);
  });

  it("weist neue C-Daten, Umwidmen und Festschreiben auch mit früherer Bestätigung ab", async () => {
    await expect(sql`insert into employees (personalnummer,vorname,nachname,geburtsdatum,art,monatsgehalt,eintritt)
      values (8,'Eva','Muster','1980-01-01','beschaeftigt',400000,'2026-10-01')`).rejects.toThrow(/Stufe C/);
    await expect(sql`update employees set art='minijob' where id=${employeeId}`).rejects.toThrow(/Stufe C/);
    await expect(lohn.abrechnen("test", { year: 2026, month: 12, zahltag: "2026-12-28" })).rejects.toThrow(/extern/);
    await expect(abrechnung(12)).rejects.toThrow(/Stufe C/);
    await expect(sql`update payslips set gegengeprueft=true, locked_at=now(), pdf=${pdf}, sha256=${"b".repeat(64)} where id=${entwurf}`).rejects.toThrow(
      /Stufe C/,
    );
    await expect(sql`update payslips set stufe='B' where id=${entwurf}`).rejects.toThrow(/Stufe C/);
    await expect(sql`delete from payslips where id=${entwurf}`).rejects.toThrow(/Stufe C/);
    await expect(sql`insert into payslip_cancellations (payslip_id, date) values (${fest}, ${heute})`).rejects.toThrow(/Stufe C/);
    await expect(lohn.entwurfNeuBerechnen("test", { id: entwurf })).rejects.toThrow(/nur noch lesbar/);
    await expect(lohn.entwurfLoeschen("test", entwurf)).rejects.toThrow(/nur noch lesbar/);
    await expect(lohn.festschreiben("test", { id: entwurf }, heute)).rejects.toThrow(/nur noch lesbar/);
    await expect(lohn.stornieren("test", { id: fest }, heute)).rejects.toThrow(/nur noch lesbar/);
  });

  it("rechnet den Minijob im selben Monat ab, ohne den Zahltag des alten Entwurfs zu ändern", async () => {
    await lohn.saveEmployee("test", null, {
      vorname: "Mia",
      nachname: "Aushilfe",
      geburtsdatum: "1990-01-01",
      eintritt: "2026-11-01",
      steuerklasse: 1,
      art: "minijob",
      monatsgehalt: 52000,
    });
    expect(await lohn.abrechnen("test", { year: 2026, month: 11, zahltag: "2026-11-30" })).toEqual({ angelegt: 1, fehler: [] });
    expect(await sql`select zahltag::text,stufe from payslips where month=11 order by stufe`).toEqual([
      { zahltag: "2026-11-30", stufe: "B" },
      { zahltag: "2026-11-26", stufe: "C" },
    ]);
  });
});
