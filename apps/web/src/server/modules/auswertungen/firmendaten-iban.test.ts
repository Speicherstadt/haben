import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Die IBAN der Firmendaten prüft Haben beim Speichern wie beim Verwenden; ein alter ungültiger Stand blockt nur, wenn er neu gespeichert wird (wie die PLZ am Kontakt, #914). */

describe.skipIf(!testDatabaseUrl)("IBAN in den Firmendaten (Postgres)", () => {
  let sql: postgres.Sql;
  let company: typeof import("../stammdaten/company.ts");
  let guard: typeof import("./settings-guard.ts");
  const actor = "test:firmendaten";
  const today = "2026-12-07";

  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("../stammdaten/company.ts");
    guard = await import("./settings-guard.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate cash_entries, journal_lines, journal_entries, vat_frequencies, vat_returns, employees, einrichtung, company, seals, audit_log, audit_chain cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  const speichern = async (iban: string) => {
    const current = await company.loadCompany();
    await guard.saveCompany(actor, company.companySchema.parse({ ...current, iban }), today);
    return (await company.loadCompany()).iban;
  };

  it("speichert eine gültige IBAN und lehnt eine mit falscher Prüfziffer ab, mit dem Feld iban", async () => {
    await expect(speichern("DE89370400440532013000")).resolves.toBe("DE89370400440532013000");
    await expect(speichern("DE88370400440532013000")).rejects.toMatchObject({
      message: "Die IBAN stimmt nicht (Prüfziffer oder Länge).",
      felder: ["iban"],
    });
  });

  it("lässt eine alte ungültige IBAN stehen, solange niemand sie neu speichert (#914)", async () => {
    // Stand von vor der Prüfung, wie ihn die Übernahme aus einer alten Instanz parst
    // (muss dem Schema-Regex genügen: DE00 würde schon das bestehende Schema ablehnen)
    await sql`update company set iban = 'DE12345678901234567890' where id = 1`;
    await expect(speichern("DE12345678901234567890")).resolves.toBe("DE12345678901234567890");
    await expect(speichern("DE88370400440532013000")).rejects.toMatchObject({ felder: ["iban"] });
    await expect(speichern("DE89370400440532013000")).resolves.toBe("DE89370400440532013000");
  });

  it("nimmt bei der Übernahme aus einer alten Instanz eine IBAN an, deren Prüfziffer nicht stimmt (#488)", async () => {
    // Eine alte Instanz hat die Prüfziffer nie geprüft; die Übernahme in eine neue Instanz darf an diesem
    // Altbestand nicht scheitern. Erst wer die IBAN hier neu speichert, bekommt die Prüfung zu sehen.
    const current = await company.loadCompany();
    const { firmendatenUebernehmen } = await import("./uebernahme.ts");
    const { db } = await import("../../db/index.ts");
    const datei = {
      ...company.companySchema.parse({ ...current, iban: "DE12345678901234567890" }),
      companySavedAt: "2026-01-01T00:00:00.000Z",
      datevBeraterNr: "",
      datevMandantNr: "",
      datevPersonenkontenAb: null,
    };
    await expect(db.transaction((tx) => firmendatenUebernehmen(tx, datei, today))).resolves.toBeUndefined();
    await expect((await company.loadCompany()).iban).toBe("DE12345678901234567890");
  });
});
