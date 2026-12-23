import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { testfirma, testkunde, testrechnung } from "../auswertungen/test-automatik.ts";
import { dkbCsv } from "./test-auszuege.ts";

/*
 * Welche Nummer im Verwendungszweck am Bankkonto ohne Klick bucht: AN-2026-001 ist mit den Standardformaten von Haben ein
 * Angebot, nicht die Rechnung 2026-001. Die Fälle im Einzelnen stehen in packages/core/src/matching-eindeutig-bankkonto.test.ts.
 */

describe.skipIf(!testDatabaseUrl)("Nummer mit fremdem Kürzel am Bankkonto (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let auto: typeof import("./auto-zuordnung.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    auto = await import("./auto-zuordnung.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Rechnung 2026-001 über 595,00 € und ein Auszug der DKB mit einem Eingang über denselben Betrag */
  async function eingangMit(purpose: string, kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await leeren(sql)`truncate import_movements, import_batches, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    await testfirma(sql, kontenrahmen, versteuerung);
    const rechnung = await testrechnung(await testkunde());
    expect(rechnung.number).toBe("2026-001");
    const [konto] = await sql<{ id: string }[]>`
      insert into bank_accounts (name, iban, auto_allocation_enabled) values ('Geschäftskonto', 'DE12120300001234567890', true) returning id`;
    await bank.importStatement("test-user", dkbCsv([["06.10.26", "Nordwerk Software GmbH", purpose, "595,00"]]), konto!.id);
    return { kontoId: konto!.id, rechnungId: rechnung.id };
  }

  const zuordnungen = () => sql<{ amount: number; invoice_id: string | null }[]>`select amount, invoice_id from allocations`;

  it.each([
    ["Angebot AN-2026-001", "SKR03", "ist"],
    ["WC-2026-001", "SKR04", "soll"],
  ] as const)("„%s“ (%s, %s): bucht nicht, auch nicht im Lauf, und bleibt ein Vorschlag", async (purpose, kontenrahmen, versteuerung) => {
    const { kontoId, rechnungId } = await eingangMit(purpose, kontenrahmen, versteuerung);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await zuordnungen()).toEqual([]);
    const [umsatz] = await bank.listTransactions(kontoId, "offen", "");
    expect((await bank.transactionDetail(umsatz!.id))?.suggestions[0]?.item.id).toBe(rechnungId);
  });

  it("„RE-2026-001“ meint die Rechnung: bucht beim Import", async () => {
    const { rechnungId } = await eingangMit("RE-2026-001");
    expect(await zuordnungen()).toEqual([{ amount: 595_00, invoice_id: rechnungId }]);
  });
});
