import type { LohnBuchungsAbrechnung } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Buchung einer eigenen Abrechnung mit Sachbezug Dienstwagen mit Postgres (#2293): Umsatzsteuer in der Voranmeldung des
 * Monats bei Ist und Soll, Gesamtumsatz, Storno samt Steuer, Kleinunternehmer. Die Buchung entsteht wie beim Festschreiben
 * aus lohnBuchung und post; Beträge wie in packages/core/src/lohn-buchung.test.ts (5.500 € Barlohn, 500 € Sachbezug).
 */

const ABRECHNUNG: LohnBuchungsAbrechnung = {
  art: "ggf",
  brutto: 6000_00,
  lohnsteuer: 1289_33,
  soli: 0,
  kirchensteuer: 116_03,
  svArbeitnehmer: 0,
  svArbeitgeber: 0,
  pauschsteuer: 0,
  netto: 4594_64,
  auszahlung: 4094_64,
};

describe.skipIf(!testDatabaseUrl)("Lohnbuchung mit Sachbezug Dienstwagen (Postgres)", () => {
  let vat: typeof import("../umsatzsteuer/index.ts");
  let auswertungen: typeof import("../auswertungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const oktober = { year: 2026, month: 10 };

  beforeAll(async () => {
    sql = await setupTestDb();
    vat = await import("../umsatzsteuer/index.ts");
    auswertungen = await import("../auswertungen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", kleinunternehmer = false) {
    await leeren(
      sql,
    )`truncate vat_return_submissions, vat_returns, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings,
      payslip_cancellations, payslips, payroll_runs, employees, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, kleinunternehmer)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, 'gmbh', ${kleinunternehmer})`;
  }

  /** Bucht die Abrechnung für Oktober 2026 mit 500 € Sachbezug; gibt die Abrechnung zurück, an der die Buchung hängt */
  async function gebucht(kleinunternehmer = false) {
    const { lohnBuchung } = await import("@haben/core");
    const { withActor } = await import("../../db/actor.ts");
    const { openBooks, post } = await import("../buchhaltung/index.ts");
    const payslipId = crypto.randomUUID();
    await withActor(actor, async (tx) => {
      const books = await openBooks(tx);
      const r = lohnBuchung(ABRECHNUNG, books.kontenrahmen, books.rechtsform, { sachbezugKfz: 500_00, fahrtkostenzuschuss: 0, kleinunternehmer });
      if (!r.ok) throw new Error(r.meldung);
      await post(tx, books, { date: "2026-10-31", description: "Lohn Oktober 2026 · Erika Muster", sourceType: "lohn", sourceId: payslipId, lines: r.lines });
    });
    return payslipId;
  }

  async function storniert(payslipId: string) {
    const { bucheStorno } = await import("./buchung.ts");
    const { withActor } = await import("../../db/actor.ts");
    await withActor(actor, (tx) => bucheStorno(tx, { id: payslipId }, "2026-11-03"));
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
    "GmbH, %s, %s: Sachbezug mit Umsatzsteuer in Kz 81 des Monats; der Storno nimmt Buchung und Steuer zurück",
    async (kontenrahmen, versteuerung) => {
      await firma(kontenrahmen, versteuerung);
      const payslipId = await gebucht();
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

      await storniert(payslipId);
      const [, storno] = await zeilen(payslipId);
      expect(storno!.map(([konto, soll, haben, schluessel]) => [konto, haben, soll, schluessel]).sort()).toEqual([...buchung!].sort());
      expect(await vat.computedValues(oktober)).toMatchObject({ kz81: 0, kz83: 0 });
      expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(0);
      // Buchung und Gegenbuchung sind versiegelt und unverändert
      const ids = (await sql<{ id: string }[]>`select id::text from journal_entries where source_type = 'lohn' and source_id = ${payslipId}`).map((e) => e.id);
      expect(ids).toHaveLength(2);
      expect(await sql`select art, befund from haben_integrity_problems(100) where zeile = any(${ids})`).toEqual([]);
    },
  );

  it.each([
    ["SKR03", "8614"],
    ["SKR04", "4949"],
  ] as const)("Kleinunternehmer, %s: Sachbezug ohne Umsatzsteuer auf %s, nichts in Kz 81, aber im Gesamtumsatz", async (kontenrahmen, konto) => {
    await firma(kontenrahmen, "ist", true);
    const payslipId = await gebucht(true);
    const [buchung] = await zeilen(payslipId);
    expect(buchung).toContainEqual([konto, 0, 500_00, null]);
    expect(buchung!.some(([, , , schluessel]) => schluessel !== null)).toBe(false);
    expect(await vat.computedValues(oktober)).toMatchObject({ kz81: 0, kz83: 0 });
    // Der Sachbezug zählt zum Gesamtumsatz, an dem die Grenze des Kleinunternehmers hängt (§ 19 Abs. 1 und 2 UStG)
    expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(500_00);
    await storniert(payslipId);
    expect((await auswertungen.gesamtumsatzForYear(2026)).included).toBe(0);
  });
});
