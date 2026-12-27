import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Antworten } from "../../../lib/einrichtung.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { pdfText } from "../rechnungen/test-pdf-text.ts";

/*
 * Bargründung (#4172) von der Einrichtung über die Einzahlung in der Bank bis zur Eröffnungsbilanz, je Kontenrahmen.
 * Alle Angaben erfunden.
 */

const VOLL = { stammkapital: 2_500_000, eingefordert: 2_500_000, tag: "2026-09-15" };
const TEILWEISE = { ...VOLL, eingefordert: 1_250_000 };

describe.skipIf(!testDatabaseUrl)("Stammkapital beim Einrichten (Postgres, #4172)", () => {
  let sql: postgres.Sql;
  let einrichtung: typeof import("./einrichtung.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let bank: typeof import("../bank/index.ts");
  let bestaetigen: typeof import("../bank/bestaetigen.ts");
  let erklaerung: typeof import("../jahreserklaerung/index.ts");
  let ebilanz: typeof import("../jahreserklaerung/ebilanz.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  const actor = "test:gruendung";
  const today = "2026-10-04";
  let folge = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    einrichtung = await import("./einrichtung.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    bank = await import("../bank/index.ts");
    bestaetigen = await import("../bank/bestaetigen.ts");
    erklaerung = await import("../jahreserklaerung/index.ts");
    ebilanz = await import("../jahreserklaerung/ebilanz.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, vat_frequencies,
      vat_returns, einrichtung, company, seals, audit_log, audit_chain cascade`;
  });

  const antworten = (kontenrahmen: "SKR03" | "SKR04", gruendung?: Antworten["gruendung"], selbstaendig: Antworten["selbstaendig"] = "gmbh"): Antworten => ({
    selbstaendig,
    kleinunternehmer: false,
    versteuerung: kontenrahmen === "SKR03" ? "ist" : "soll",
    voranmeldung: null,
    ohneVorsteuerabzug: null,
    kontenrahmen,
    bereiche: {},
    ...(gruendung ? { gruendung } : {}),
  });
  const speichern = (eingabe: Antworten) => einrichtung.einrichtungSpeichern(actor, eingabe, today);
  const salden = async () =>
    Object.fromEntries(
      (await sql<{ account: string; saldo: string }[]>`select account, sum(debit - credit) as saldo from journal_lines group by account order by account`).map(
        (r) => [r.account, Number(r.saldo)],
      ),
    );
  const buchungen = async () => (await sql<{ n: number }[]>`select count(*)::int as n from journal_entries`)[0]!.n;

  async function eingang(amount: number, purpose: string, tag = "2026-09-20") {
    folge += 1;
    const [vorhanden] = await sql<{ id: string }[]>`select id from bank_accounts`;
    const konto =
      vorhanden ??
      (
        await sql<
          { id: string }[]
        >`insert into bank_accounts (name, iban, purpose) values ('Geschäftskonto', 'DE12120300001234567890', 'geschaeft') returning id`
      )[0]!;
    const [abruf] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto.id}, 'umsatz.csv', ${String(folge).padStart(64, "0")}, 'swan', 1, 0) returning id`;
    const [row] = await sql<{ id: string }[]>`
      insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, counterparty_iban, purpose, dedup_hash)
      values (${konto.id}, ${abruf!.id}, ${tag}, ${amount}, 'Erika Musterfrau', 'DE02120300000000202051', ${purpose}, ${`h${folge}`}) returning id`;
    return row!.id;
  }
  const vorschlag = async (id: string) => (await bank.transactionDetail(id))?.direct ?? null;

  describe.each([
    ["SKR03", { bank: "1200", kapital: "0800", gesellschafter: "0730", nichtEingefordert: "0820" }],
    ["SKR04", { bank: "1800", kapital: "2900", gesellschafter: "3510", nichtEingefordert: "2910" }],
  ] as const)("%s", (kr, k) => {
    it("Einrichtung und Einzahlung: Verrechnungskonto null, Bank und gezeichnetes Kapital je 25.000 €", async () => {
      await speichern(antworten(kr, VOLL));
      expect((await stammdaten.loadCompany()).foundedOn).toBe(VOLL.tag);
      expect(await salden()).toEqual({ [k.gesellschafter]: 2_500_000, [k.kapital]: -2_500_000 });
      expect(await sql`select date::text, source_type from journal_entries`).toEqual([{ date: VOLL.tag, source_type: "manuell" }]);

      const id = await eingang(2_500_000, "Gutschrift");
      expect(await vorschlag(id)).toMatchObject({ kind: "privat", reasons: [expect.stringContaining("Stammkapital")] });
      // Vorschlagen bucht nichts; erst das Bestätigen in der Liste
      expect(await buchungen()).toBe(1);
      expect(await bestaetigen.bestaetigeVorschlaege(actor, [id])).toBe(1);
      expect(await salden()).toEqual({ [k.bank]: 2_500_000, [k.gesellschafter]: 0, [k.kapital]: -2_500_000 });
      expect(await vorschlag(await eingang(2_500_000, "Stammeinlage"))).toBeNull();
      expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
    });

    it("Teileinzahlung lässt den Rest offen und weiter vorschlagen", async () => {
      await speichern(antworten(kr, VOLL));
      const erste = await eingang(1_000_000, "Stammeinlage Gesellschafterin A");
      await bestaetigen.bestaetigeVorschlaege(actor, [erste]);
      expect(await salden()).toMatchObject({ [k.bank]: 1_000_000, [k.gesellschafter]: 1_500_000, [k.kapital]: -2_500_000 });
      expect(await vorschlag(await eingang(1_500_000, ""))).toMatchObject({ kind: "privat", reasons: [expect.stringContaining("15.000,00")] });
      expect(await vorschlag(await eingang(1_600_000, "Stammeinlage"))).toBeNull();
      // Eine aufgehobene Zuordnung zählt nicht mehr als Einzahlung
      const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where transaction_id = ${erste}`;
      await bank.reverseAllocation(actor, zuordnung!.id);
      expect(await vorschlag(erste)).toMatchObject({ kind: "privat" });
      expect(await buchhaltung.offeneEinlage()).toBe(2_500_000);
    });

    it("eine nicht voll eingeforderte Einlage steht offen vom Kapital abgesetzt, auch in der E-Bilanz (§ 272 Abs. 1 HGB)", async () => {
      await speichern(antworten(kr, TEILWEISE));
      expect(await salden()).toEqual({ [k.gesellschafter]: 1_250_000, [k.nichtEingefordert]: 1_250_000, [k.kapital]: -2_500_000 });
      expect(await buchhaltung.offeneEinlage()).toBe(1_250_000);
      const { daten, issues } = await ebilanz.ebilanzDaten(2026, await stammdaten.loadCompany());
      expect(issues.filter((i) => i.tone === "fehler")).toEqual([]);
      expect(daten.werte).toMatchObject({ "bs.eqLiab.equity.subscribed.corp": 2_500_000, "bs.eqLiab.equity.subscribed.unpaidCap": 1_250_000 });
      // Die Kürzung ist keine Ausschüttung, eingelegt ist nur der eingeforderte Teil
      expect(daten.bvv).toMatchObject({ einlagen: 1_250_000, ausschuettungen: 0 });
      // Den Rest später einfordern: wieder eine offene Einlage
      await buchhaltung.createManualEntry(
        actor,
        {
          date: "2026-10-01",
          description: "Rest der Einlage eingefordert",
          lines: [
            { account: k.gesellschafter, debit: 1_250_000, credit: 0 },
            { account: k.nichtEingefordert, debit: 0, credit: 1_250_000 },
          ],
        },
        today,
      );
      expect(await buchhaltung.offeneEinlage()).toBe(2_500_000);
      const danach = await ebilanz.ebilanzDaten(2026, await stammdaten.loadCompany());
      expect(danach.daten.bvv).toMatchObject({ einlagen: 2_500_000, ausschuettungen: 0 });
    });

    it("Eröffnungsbilanz zum Gründungstag geht auf, auch nach der Einzahlung", async () => {
      await speichern(antworten(kr, TEILWEISE));
      await expect(erklaerung.eroeffnungsbilanzPdf(today)).rejects.toThrow(/Name der Gesellschaft/);
      await sql`update company set name = 'Nordlicht GmbH', ort = 'Bremen'`;
      await bestaetigen.bestaetigeVorschlaege(actor, [await eingang(1_250_000, "Stammeinlage")]);
      const { filename, pdf } = await erklaerung.eroeffnungsbilanzPdf(today);
      expect(filename).toContain("Eroeffnungsbilanz-2026-09-15");
      const text = (await pdfText(pdf))!.replace(/\s+/g, " ");
      for (const teil of ["Eröffnungsbilanz zum 15.09.2026", "Nordlicht GmbH", "Eingefordertes Kapital", "-12.500,00", "25.000,00"])
        expect(text).toContain(teil);
      expect(text).toMatch(/Summe Aktiva 12\.500,00/);
      expect(text).toMatch(/Summe Passiva .*12\.500,00/);
      expect(await erklaerung.eroeffnungsbilanzStand(2026)).toEqual({ stichtag: "2026-09-15" });
      expect(await erklaerung.eroeffnungsbilanzStand(2027)).toBeNull();
    });
  });

  it("bietet die Frage nur ohne Buchungen an und lehnt sie danach auch am Server ab", async () => {
    expect((await einrichtung.einrichtungStand(today)).gruendung).toEqual({ foundedOn: null });
    await speichern(antworten("SKR03", VOLL));
    expect((await einrichtung.einrichtungStand(today)).gruendung).toBeNull();
    await expect(speichern(antworten("SKR03", VOLL))).rejects.toThrow(/schon Buchungen/);
    expect(await buchungen()).toBe(1);
  });

  it("bucht nichts ohne Angabe, etwa beim Umzug, und auch dann bei unverändertem Voranmeldungszeitraum", async () => {
    await speichern(antworten("SKR04"));
    expect(await buchungen()).toBe(0);
    await speichern({ ...antworten("SKR04", { ...VOLL, stammkapital: 100_000, eingefordert: 100_000 }, "ug"), voranmeldung: "vierteljaehrlich" });
    expect(await salden()).toEqual({ "3510": 100_000, "2900": -100_000 });
  });

  it.each([
    ["Einzelunternehmen", "gewerbe", VOLL, /GmbH und UG/],
    ["Tag in der Zukunft", "gmbh", { ...VOLL, tag: "2026-10-05" }, /Zukunft/],
    ["zu wenig Stammkapital", "gmbh", { ...VOLL, stammkapital: 1_000_000, eingefordert: 1_000_000 }, /25\.000/],
    ["UG nur teilweise", "ug", { ...VOLL, stammkapital: 100_000, eingefordert: 50_000 }, /UG/],
  ] as const)("lehnt ab und speichert dann gar nichts: %s", async (_, selbstaendig, gruendung, meldung) => {
    await expect(speichern(antworten("SKR03", gruendung, selbstaendig))).rejects.toThrow(meldung);
    expect(await buchungen()).toBe(0);
    expect((await stammdaten.loadCompany()).foundedOn).toBeNull();
    expect(await stammdaten.loadEinrichtung()).toBeNull();
  });

  it("nach dem Storno der Gründungsbuchung gibt es keine Eröffnungsbilanz und keinen Vorschlag mehr", async () => {
    await speichern(antworten("SKR03", VOLL));
    const [entry] = await sql<{ id: string }[]>`select id from journal_entries`;
    await buchhaltung.reverseManualEntry(actor, entry!.id);
    expect(await erklaerung.eroeffnungsbilanzStand(2026)).toBeNull();
    expect(await buchhaltung.offeneEinlage()).toBe(0);
    await expect(erklaerung.eroeffnungsbilanzPdf(today)).rejects.toThrow(/Gründungsbuchung/);
  });
});
