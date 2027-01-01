import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Welche Sondervorauszahlung gezahlt ist, liest Haben aus den Buchungen auf ihrem Konto (1781, 3830). Wird eine Zuordnung
 * aufgehoben, ging das Geld nicht für sie an das Finanzamt: Sie ist weiter fällig (§ 48 Abs. 1 Satz 5 UStDV), und ein von Hand
 * eingetragener Stand lässt sich zurücknehmen (Review zu #4293).
 */
describe.skipIf(!testDatabaseUrl)("Gezahlte Sondervorauszahlung (Postgres, #2788)", () => {
  let dauerfrist: typeof import("./dauerfrist.ts");
  let liquiditaet: typeof import("../liquiditaet/index.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const BETRAG = 240_000;

  beforeAll(async () => {
    sql = await setupTestDb();
    dauerfrist = await import("./dauerfrist.ts");
    liquiditaet = await import("../liquiditaet/index.ts");
    bank = await import("../bank/index.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  const vonHand = (fromMonth: number | null) => dauerfrist.saveDauerfrist(actor, { year: 2026, active: true, sondervorauszahlung: BETRAG, fromMonth });
  /** Offene Sondervorauszahlungen in der Liquiditätsvorschau */
  const offen = async (tag: string) =>
    (await liquiditaet.liquiditaetsvorschau(tag, "6m")).vorschau.zeitraeume
      .flatMap((z) => z.posten)
      .filter((p) => p.quelle.art === "sondervorauszahlung")
      .map((p) => [p.text, p.datum]);

  for (const { kontenrahmen, versteuerung, geldkonto, konto, einlage } of [
    { kontenrahmen: "SKR03", versteuerung: "ist", geldkonto: "1200", konto: "1781", einlage: "1890" },
    { kontenrahmen: "SKR04", versteuerung: "soll", geldkonto: "1800", konto: "3830", einlage: "2180" },
  ]) {
    describe(`${kontenrahmen}, ${versteuerung === "ist" ? "Ist" : "Soll"}`, () => {
      beforeEach(async () => {
        await leeren(sql)`truncate vat_extension_submissions, vat_extensions, vat_frequencies, vat_returns, allocations, bank_transactions, bank_imports,
          bank_accounts, journal_lines, journal_entries, company cascade`;
        await sql`insert into company (id, name, bundesland, versteuerung, kontenrahmen) values (1, 'Testfirma', 'BY', ${versteuerung}, ${kontenrahmen})`;
        await buchen("2024-01-02", geldkonto, einlage);
      });

      /** Soll an Haben, festgeschrieben */
      async function buchen(date: string, soll: string, haben: string) {
        await sql.begin(async (tx) => {
          const [e] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
            values (${date}, 'Test', 'manuell', gen_random_uuid(), ${kontenrahmen}) returning id`;
          await tx`insert into journal_lines (entry_id, account, debit, credit) values (${e!.id}, ${soll}, ${BETRAG}, 0), (${e!.id}, ${haben}, 0, ${BETRAG})`;
          await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
        });
      }

      /** Bankumsatz über 2.400 € der Sondervorauszahlung zugeordnet und die Zuordnung am selben Tag aufgehoben */
      async function zugeordnetUndAufgehoben(tag: string) {
        const [jahr, monat, tagImMonat] = tag.split("-");
        const datum = `${tagImMonat}.${monat}.${jahr!.slice(2)}`;
        const csv = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n"${datum}";"${datum}";"Gebucht";"Testfirma";"Finanzamt Regensburg";"Einkommensteuer";"Ausgang";"DE02100100100006820101";"-2.400,00";"";"";""\n`;
        await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "umsatz.csv" }, null);
        const [umsatz] = await sql`select id from bank_transactions`;
        await bank.allocate(actor, { kind: "sondervorauszahlung", transactionId: umsatz!.id, amount: -BETRAG });
        const [zuordnung] = await sql`select id from allocations where reverses_id is null`;
        await bank.reverseAllocation(actor, zuordnung!.id, tag);
        // Buchung und Gegenbuchung stehen beide auf dem Konto
        const zeilen = await sql`select debit::int, credit::int from journal_lines where account = ${konto} order by debit desc`;
        expect([...zeilen]).toEqual([
          { debit: BETRAG, credit: 0 },
          { debit: 0, credit: BETRAG },
        ]);
      }

      it("Beginn Juni, Zuordnung aufgehoben: weiter zum 10.07.2026 fällig, und der Eintrag lässt sich zurücknehmen", async () => {
        await vonHand(6);
        await zugeordnetUndAufgehoben("2026-07-03");
        expect(await offen("2026-07-05")).toEqual([["Sondervorauszahlung 2026", "2026-07-10"]]);
        await dauerfrist.saveDauerfrist(actor, { year: 2026, active: false, sondervorauszahlung: null, fromMonth: null });
        expect(await dauerfrist.loadDauerfrist()).toMatchObject([{ year: 2026, active: false }]);
      }, 60_000);

      it("Beginn Dezember, Zuordnung aufgehoben: 2026 weiter zum 11.01.2027 fällig, 2027 zum 10.02.", async () => {
        await vonHand(12);
        await zugeordnetUndAufgehoben("2026-12-22");
        expect(await offen("2026-12-27")).toEqual([
          ["Sondervorauszahlung 2026", "2027-01-11"],
          ["Sondervorauszahlung 2027", "2027-02-10"],
        ]);
      }, 60_000);

      it("Beginn Dezember, zurückgebucht und neu gezahlt: zählt einmal, 2027 bleibt offen", async () => {
        await vonHand(12);
        await buchen("2027-01-08", konto, geldkonto);
        await buchen("2027-01-08", geldkonto, konto);
        await buchen("2027-01-08", konto, geldkonto);
        expect(await offen("2027-01-09")).toEqual([["Sondervorauszahlung 2027", "2027-02-10"]]);
      }, 60_000);

      // Die Gegenbuchung darf die echte Zahlung im selben Jahr nicht mindern
      it("Beginn Dezember, Zuordnung im Januar aufgehoben, danach 2026 und 2027 gezahlt: nichts mehr offen", async () => {
        await vonHand(12);
        await zugeordnetUndAufgehoben("2027-01-08");
        await buchen("2027-01-08", konto, geldkonto);
        await buchen("2027-02-05", konto, geldkonto);
        expect(await offen("2027-02-06")).toEqual([]);
      }, 60_000);

      it("eine Erstattung für das Vorjahr ist keine Zahlung", async () => {
        await vonHand(null);
        await buchen("2026-01-20", geldkonto, konto);
        expect(await offen("2026-01-25")).toEqual([["Sondervorauszahlung 2026", "2026-02-10"]]);
      }, 60_000);
    });
  }
});
