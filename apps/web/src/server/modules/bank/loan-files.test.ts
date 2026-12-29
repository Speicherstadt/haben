import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sperrtest } from "../../testdaten/test-banksperren.ts";

/*
 * Unterlagen am Darlehen (#325). Was sie mit denen am Kontakt gemeinsam haben (Dateitypen, Reihenfolge, Ändern), prüft
 * contact-files.test.ts; hier steht, was am Darlehen hängt. Alle Daten sind erfunden.
 */

const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n${text}\n%%EOF`);

describe.skipIf(!testDatabaseUrl)("Unterlagen am Darlehen (Postgres, #325)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  let storage: typeof import("../../storage.ts");
  const lena = "nutzer-lena";
  let hausbank: string;
  let familie: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    storage = await import("../../storage.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate loan_files, loans, contact_files, contacts, audit_log cascade`;
    const rows = await sql`insert into loans (name, lender, term, purpose)
      values ('Hausbank', 'bank', 'bis5', 'betrieb'), ('Familie', 'sonstige', 'ohne', 'betrieb') returning id`;
    [hausbank, familie] = rows.map((row) => row.id as string) as [string, string];
  });

  const add = (bytes: Uint8Array, label = "Darlehensvertrag", loanId = hausbank) =>
    bank.addLoanFile(lena, loanId, { label, date: "2026-03-01" }, { bytes, filename: "vertrag.pdf" });

  it("legt den Vertrag am Darlehen ab, benennt ihn um und löscht ihn; jeder Schritt steht im Audit-Log", async () => {
    const id = await add(pdf("vertrag"));
    expect(await bank.listLoanFiles(hausbank)).toMatchObject([{ id, label: "Darlehensvertrag", date: "2026-03-01", filename: "vertrag.pdf" }]);
    expect(await bank.listLoanFiles(familie)).toEqual([]);
    expect(new Uint8Array((await bank.loadLoanFile(id))!.bytes)).toEqual(pdf("vertrag"));

    expect(await bank.updateLoanFile(lena, id, { label: "Kreditvertrag", date: "2026-03-01" })).toBe(true);
    expect(await bank.deleteLoanFile(lena, id)).toBe(true);
    expect(await bank.deleteLoanFile(lena, id)).toBe(false);
    expect(await bank.loadLoanFile(id)).toBeNull();
    const log =
      await sql`select action, actor, coalesce(new_value, old_value) ->> 'label' as label from audit_log where table_name = 'loan_files' order by seq`;
    expect(log.map((zeile) => ({ ...zeile }))).toEqual([
      { action: "INSERT", actor: lena, label: "Darlehensvertrag" },
      { action: "UPDATE", actor: lena, label: "Kreditvertrag" },
      { action: "DELETE", actor: lena, label: "Kreditvertrag" },
    ]);
  });

  it("nimmt dieselbe Datei je Darlehen nur einmal, auch aus zwei Tabs, und kein unbekanntes Darlehen", async () => {
    const hochladen = () => add(pdf("vertrag"));
    const fehler = await sperrtest(sql).gleichzeitig((halter) => halter`select id from loans where id = ${hausbank} for update`, hochladen, hochladen);
    expect(fehler).toEqual(["Diese Datei liegt schon am Darlehen, als „Darlehensvertrag“."]);
    await add(pdf("vertrag"), "Rahmenvertrag", familie);
    expect(await bank.listLoanFiles(familie)).toHaveLength(1);
    await expect(add(pdf("x"), "Vertrag", crypto.randomUUID())).rejects.toThrow("Darlehen nicht gefunden.");
    await expect(add(new TextEncoder().encode("<a/>"))).rejects.toThrow("Als Unterlage sind PDF");
  });

  it("behält die Datei im Speicher, solange sie noch am Kontakt liegt, und umgekehrt", async () => {
    const { addContactFile, deleteContactFile } = await import("../stammdaten/index.ts");
    const [kontakt] = await sql<{ id: string }[]>`insert into contacts (name) values ('Hausbank Bremen') returning id`;
    const amKontakt = (bytes: Uint8Array) => addContactFile(lena, kontakt!.id, { label: "Vertrag", date: "2026-03-01" }, { bytes, filename: "vertrag.pdf" });
    const zuerstDarlehen = pdf("zuerst am Darlehen gelöscht");
    const darlehenA = await add(zuerstDarlehen);
    const kontaktA = await amKontakt(zuerstDarlehen);
    await bank.deleteLoanFile(lena, darlehenA);
    expect(new Uint8Array(await storage.loadFile(storage.sha256Of(zuerstDarlehen)))).toEqual(zuerstDarlehen);
    await deleteContactFile(lena, kontaktA);
    await expect(storage.loadFile(storage.sha256Of(zuerstDarlehen))).rejects.toThrow();

    const zuerstKontakt = pdf("zuerst am Kontakt gelöscht");
    const darlehenB = await add(zuerstKontakt);
    await deleteContactFile(lena, await amKontakt(zuerstKontakt));
    expect(new Uint8Array((await bank.loadLoanFile(darlehenB))!.bytes)).toEqual(zuerstKontakt);
  });

  it("lässt sich nicht am Audit-Log vorbei leeren", async () => {
    await add(pdf("vertrag"));
    await expect(sql`truncate loan_files`).rejects.toThrow(/TRUNCATE/i);
  });
});
