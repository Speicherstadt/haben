import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { EricGeprueftClient } from "../../test-eric.ts";

/*
 * Körperschaft- und Gewerbesteuererklärung im Rumpfwirtschaftsjahr (#2881): Die GmbH ist am 15.03.2025 gegründet, ihr
 * Wirtschaftsjahr beginnt im Oktober. Das Jahr 2025 läuft vom 15.03. bis 30.09.2025 (§ 8b Satz 2 Nr. 1 EStDV). Die KSt
 * nennt diesen Zeitraum und die Gründung; die GewSt hat kein Feld für den Zeitraum, denn Erhebungszeitraum ist das
 * Kalenderjahr, in dem das Wirtschaftsjahr endet (§ 10 Abs. 2 GewStG). Beide rechnen nur mit den Buchungen bis 30.09.
 * Alle Daten sind erfunden.
 */
describe.skipIf(!testDatabaseUrl)("Erklärungen der GmbH im Rumpfwirtschaftsjahr (Postgres)", () => {
  let sql: postgres.Sql;
  let erklaerung: typeof import("./kapg-erklaerung.ts");
  let kst: typeof import("../koerperschaft/koerperschaft.ts");
  let ledger: typeof import("../buchhaltung/ledger.ts");
  const actor = "test-user";
  const today = "2026-02-10";

  beforeAll(async () => {
    sql = await setupTestDb();
    erklaerung = await import("./kapg-erklaerung.ts");
    kst = await import("../koerperschaft/koerperschaft.ts");
    ledger = await import("../buchhaltung/ledger.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function book(date: string, lines: [string, number, number][]) {
    const { withActor } = await import("../../db/actor.ts");
    return withActor(actor, async (tx) =>
      ledger.post(tx, await ledger.openBooks(tx), {
        date,
        description: "Test",
        sourceType: "document",
        sourceId: globalThis.crypto.randomUUID(),
        lines: lines.map(([account, debit, credit]) => ({ account, debit, credit, taxCode: null })),
      }),
    );
  }

  it.each([
    ["SKR03", "ist", { bank: "1200", kapital: "0800", erloes: "8400", ust: "1776" }],
    ["SKR04", "soll", { bank: "1800", kapital: "2900", erloes: "4400", ust: "3806" }],
  ] as const)(
    "%s, %s: KSt mit Zeitraum 15.03. bis 30.09.2025 und Gründung, GewSt mit dem Gewinn dieses Zeitraums, beide bestehen die Prüfung",
    async (kontenrahmen, versteuerung, k) => {
      await leeren(sql)`truncate journal_lines, journal_entries, corporate_tax_inputs, elster_certificates, company cascade`;
      await sql.begin(async (tx) => {
        for (const table of ["year_closings", "annual_submissions"]) {
          await tx.unsafe(`alter table ${table} disable trigger ${table}_append_only`);
          await tx.unsafe(`delete from ${table}`);
          await tx.unsafe(`alter table ${table} enable trigger ${table}_append_only`);
        }
      });
      await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform,
                                     taetigkeit, wirtschaftsjahr_beginn, founded_on)
        values (1, 'Nordlicht GmbH', 'Hafenallee 3', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
                ${kontenrahmen}, ${versteuerung}, 'gmbh', 'Entwicklung von Software', 10, '2025-03-15')`;
      await book("2025-03-16", [
        [k.bank, 2_500_000, 0],
        [k.kapital, 0, 2_500_000],
      ]);
      // 10.000 € netto im Rumpfwirtschaftsjahr, 50.000 € im Oktober 2025 (Jahr 2026)
      const erloes = (date: string, netto: number) =>
        book(date, [
          [k.bank, netto + (netto * 19) / 100, 0],
          [k.erloes, 0, netto],
          [k.ust, 0, (netto * 19) / 100],
        ]);
      await erloes("2025-06-15", 1_000_000);
      await erloes("2025-10-15", 5_000_000);

      await kst.saveKapgAngaben(actor, 2025, { hebesatz: 400, verlustvortragKst: 0, verlustvortragGewst: 0 });
      // Ohne gespeicherte Angaben schlägt Haben die Gründung aus den Firmendaten vor
      const { angaben } = await kst.kapgErklaerungAngaben(2025);
      expect(angaben.gruendung).toBe("2025-03-15");
      await kst.saveKapgErklaerungAngaben(actor, 2025, {
        ...angaben,
        anteilseigner: [
          { name: "Erika Gesellschafter", strasse: "Hafenallee 3", plzOrt: "93047 Regensburg", idnr: "86095742719", beteiligung: 2_500_000, anteil: 10_000 },
        ],
      });

      const client = new EricGeprueftClient();
      for (const form of ["kst", "gewst"] as const) {
        expect((await erklaerung.submitKapg(actor, form, 2025, client, { kind: "validate", today })).ok).toBe(true);
      }
      const protokoll = await sql`select form, request_xml from annual_submissions`;
      const xml = (form: string) => protokoll.find((row) => row.form === form)?.request_xml as string;
      expect(xml("kst")).toContain("<E8002606>15.03.2025</E8002606>");
      expect(xml("kst")).toContain("<E8002607>30.09.2025</E8002607>");
      expect(xml("kst")).toContain("<E8000703>1</E8000703>");
      expect(xml("gewst")).toContain("<E4001703>10000</E4001703>");
    },
    120_000,
  );
});
