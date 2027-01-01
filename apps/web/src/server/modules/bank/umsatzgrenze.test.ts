import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { dkbCsv } from "./test-auszuege.ts";

/* Höchstzahl der Umsätze je Datei, für erkannte Formate und für die Spaltenzuordnung */
const ZU_VIELE = 100_001;
const MELDUNG =
  "Die Datei enthält 100.001 Umsätze, Haben übernimmt höchstens 100.000 je Datei. Teile sie nach Zeiträumen auf, etwa mit einem Export je Quartal, und importiere die Teile nacheinander.";

const bytes = (text: string) => new TextEncoder().encode(text);

describe.skipIf(!testDatabaseUrl)("Umsätze je Datei (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let zuordnung: typeof import("./csv-zuordnung.ts");
  let sql: Awaited<ReturnType<typeof setupTestDb>>;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    zuordnung = await import("./csv-zuordnung.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const nichtsGespeichert = async () => expect((await sql`select count(*)::int as n from bank_imports`)[0]!.n).toBe(0);

  it("lehnt eine Datei mit zu vielen Umsätzen in einem erkannten Format ab", async () => {
    const zeilen = Array.from({ length: ZU_VIELE }, (): [string, string, string, string] => ["01.03.25", "A", "B", "-1,00"]);
    const datei = { ...dkbCsv(zeilen), filename: "jahr.csv" };
    await expect(bank.importStatement("test-user", datei, null)).rejects.toThrow(`jahr.csv: ${MELDUNG}`);
    await nichtsGespeichert();
  }, 60_000);

  it("lehnt sie auch mit Spaltenzuordnung ab", async () => {
    const konto = await bank.createAccount("test-user", { name: "Geschäftskonto", iban: "DE89370400440532013000" });
    const datei = { filename: "jahr.csv", bytes: bytes(`Datum;Betrag\n${"01.03.2025;-1,00\n".repeat(ZU_VIELE)}`) };
    const eingabe = {
      accountId: konto.id,
      headerRow: 0,
      mapping: { header: ["Datum", "Betrag"], columns: { bookingDate: 0, amount: 1 }, amountFormat: "de" as const },
    };
    await expect(zuordnung.importCsvZuordnung("test-user", datei, eingabe)).rejects.toThrow(`jahr.csv: ${MELDUNG}`);
    await nichtsGespeichert();
  }, 60_000);
});
