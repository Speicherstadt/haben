import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, expect, describe, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

// #2378, #4066: Die Steuerberatung lädt das Jahresarchiv herunter und sieht Notizen und Unterlagen nicht, also fehlt ihr Inhalt im Änderungsprotokoll darin
describe.skipIf(!testDatabaseUrl)("Änderungsprotokoll im Jahresarchiv (Postgres)", () => {
  let sql: postgres.Sql;
  let auditCsv: typeof import("./export-audit.ts").auditCsv;

  beforeAll(async () => {
    sql = await setupTestDb();
    auditCsv = (await import("./export-audit.ts")).auditCsv;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate contact_files, contact_notes, contacts, loan_files, loans, invoices, text_blocks, audit_log, audit_chain cascade`;
  });

  async function protokoll(leser?: "steuerberatung"): Promise<string> {
    const teile: Uint8Array[] = [];
    for await (const teil of auditCsv(Number(today().slice(0, 4)), leser)) teile.push(teil);
    return new TextDecoder().decode(Buffer.concat(teile));
  }

  it("zeigt der Steuerberatung weder Rechnungsentwürfe noch Einstellungen, aber jede Zeile der Kette", async () => {
    await sql`insert into contacts (name) values ('Nordwerk GmbH')`;
    const [entwurf] = await sql`insert into invoices (issue_date, due_date, note) values (current_date, current_date, 'Entwurfsnotiz') returning id`;
    await sql`insert into invoice_lines (invoice_id, position, description, quantity, unit, unit_price, tax_rate, net)
      values (${entwurf!.id}, 1, 'Entwurfsposition', 1000, 'Stk.', 100, 1900, 100)`;
    await sql`insert into text_blocks (name, kind, text) values ('Baustein', 'kopf', 'Einstellungstext')`;
    await sql`insert into invoices (issue_date, due_date, note, status, number, locked_at) values (current_date, current_date, 'Festgeschrieben', 'final', 'RE-1', now())`;
    const voll = await protokoll();
    const kanzlei = await protokoll("steuerberatung");
    for (const wert of ["Entwurfsnotiz", "Entwurfsposition", "Einstellungstext"]) {
      expect(voll, wert).toContain(wert);
      expect(kanzlei, wert).not.toContain(wert);
    }
    expect(kanzlei).toContain("Nordwerk GmbH");
    expect(kanzlei).toContain("Festgeschrieben");
    const spalten = (csv: string, von: number, bis?: number) =>
      csv
        .split("\r\n")
        .slice(1, -1)
        .map((zeile) => zeile.split(";").slice(von, bis).join(";"));
    expect(spalten(kanzlei, -4, -2)).toEqual(spalten(voll, -4, -2));
    // Am Hash ließe sich ein fehlender Wert durch Probieren bestätigen
    expect(new Set(spalten(kanzlei, -2))).toEqual(new Set([";"]));
    expect(spalten(voll, -2).every((hashes) => /^[0-9a-f]{64};[0-9a-f]{64}$/.test(hashes))).toBe(true);
  });

  it("macht den Hash einer Notiz mit einem Zufallswert unabhängig vom Text, der im Archiv fehlt", async () => {
    const [kontakt] = await sql`insert into contacts (name) values ('Nordwerk GmbH') returning id`;
    const [notiz] =
      await sql`insert into contact_notes (contact_id, text, created_by) values (${kontakt!.id}, 'zahlt schlecht', 'test') returning id, audit_zufall`;
    const [danach] = await sql`update contact_notes set text = 'zahlt gut' where id = ${notiz!.id} returning audit_zufall`;
    expect(danach!.audit_zufall).not.toBe(notiz!.audit_zufall);
    const [eintrag] = await sql`select new_value ->> 'audit_zufall' as zufall from audit_log where table_name = 'contact_notes' order by seq limit 1`;
    expect(eintrag!.zufall).toBe(notiz!.audit_zufall);
    const voll = await protokoll();
    expect(voll).toContain("contact_notes");
    for (const wert of ["zahlt schlecht", "zahlt gut", "audit_zufall", notiz!.audit_zufall, danach!.audit_zufall]) expect(voll).not.toContain(wert);
  });

  it("nennt der Steuerberatung auch im Prüfwert und in der Verfahrensdokumentation keinen Hash", async () => {
    await sql`insert into contacts (name) values ('Nordwerk GmbH')`;
    const { exportYear } = await import("./export.ts");
    const mitHash = async (leser?: "steuerberatung") => {
      const teile: Uint8Array[] = [];
      for await (const teil of exportYear(Number(today().slice(0, 4)), new Date(), [], leser)) teile.push(teil);
      const dateien = unzipSync(Buffer.concat(teile));
      return ["protokoll/pruefwert.txt", "verfahrensdokumentation.md"].filter((pfad) =>
        /Nr\. \d+ · [0-9a-f]{64}/.test(new TextDecoder().decode(dateien[pfad])),
      );
    };
    expect(await mitHash()).toEqual(["protokoll/pruefwert.txt", "verfahrensdokumentation.md"]);
    expect(await mitHash("steuerberatung")).toEqual([]);
  });

  it("die LIESMICH der Steuerberatung sagt, wo die Werte stehen, nicht nur, wo einzelne fehlen", async () => {
    const { readme } = await import("./export-readme.ts");
    const text = readme(2026, new Date(), undefined, "steuerberatung").replace(/\s+/g, " ");
    expect(text).toContain("Werte stehen in audit.csv nur bei Buchhaltung und Stammdaten");
    expect(text).toContain("Für eine Prüfung (Z3) lädt der Inhaber das Archiv.");
    expect(readme(2026, new Date(), undefined)).not.toContain("Zugang der Steuerberatung geladen");
  });

  it("nennt jede Änderung einer Notiz, aber nicht ihren Text", async () => {
    const [contact] = await sql`insert into contacts (name) values ('Nordwerk GmbH') returning id`;
    const [note] = await sql`insert into contact_notes (contact_id, text, created_by) values (${contact!.id}, 'Streng vertraulich', 'x') returning id`;
    await sql`update contact_notes set text = 'Immer noch vertraulich'`;
    await sql`delete from contact_notes`;
    const csv = await protokoll();
    const rows = csv.split("\r\n").filter((row) => row.includes(";contact_notes;"));
    expect(rows.map((row) => row.split(";")[4])).toEqual(["INSERT", "UPDATE", "DELETE"]);
    for (const row of rows) expect(row).toContain(note!.id as string);
    expect(csv).not.toContain("vertraulich");
    // Andere Tabellen behalten ihre Werte
    expect(csv).toContain("Nordwerk GmbH");
  });

  it.each([
    ["contact_files", "contact_id"],
    ["loan_files", "loan_id"],
  ])("nennt jede Änderung einer Unterlage (%s), aber weder Bezeichnung und Dateinamen noch Größe und Prüfsumme der Datei", async (tabelle, spalte) => {
    const [besitzer] =
      tabelle === "contact_files"
        ? await sql`insert into contacts (name) values ('Nordwerk GmbH') returning id`
        : await sql`insert into loans (name, lender, term, purpose) values ('Hausbank', 'bank', 'ohne', 'betrieb') returning id`;
    const sha256 = "ab".repeat(32);
    const [file] = await sql`insert into ${sql(tabelle)} (${sql(spalte)}, label, date, filename, mime_type, sha256, size, created_by)
      values (${besitzer!.id}, 'Vertraulicher Vertrag', '2026-01-01', 'vertraulich.pdf', 'application/pdf', ${sha256}, 987654321, 'x') returning id`;
    await sql`update ${sql(tabelle)} set label = 'Sehr vertraulich'`;
    await sql`delete from ${sql(tabelle)}`;
    const csv = await protokoll();
    const rows = csv.split("\r\n").filter((row) => row.includes(`;${tabelle};`));
    expect(rows.map((row) => row.split(";")[4])).toEqual(["INSERT", "UPDATE", "DELETE"]);
    for (const row of rows) expect(row).toContain(file!.id as string);
    expect(csv).not.toMatch(/vertraulich/i);
    expect(csv).not.toContain(sha256);
    expect(csv).not.toContain("987654321");
  });
});
