import { ACCOUNTS } from "@haben/core";
import { parseDatevBuchungsstapel } from "@haben/import";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { tamper } from "./test-anhaengbar.ts";
import { type Fall, FAELLE, kost1Korrektur, LEHRE, minus, NACHGETRAGEN, OHNE, type Position, PV, SIEBEN } from "./test-kost1-korrektur.ts";
import { actor, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Eine Korrektur, die Umsatz eines Satzes nur auf eine andere KOST1 umhängt: Ihre Steuer zu diesem Satz ist zusammen null oder ein
 * paar Cent, je KOST1 aber die Steuer auf deren Erlös. Ihre eigene Buchung trägt sie, auch ganz ohne Zahlung.
 */

describe.skipIf(!testDatabaseUrl)("Korrektur hängt Umsatz auf eine andere KOST1 um (Postgres)", () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, verrechne, zahle, steuer, kennzahlen, einnahmen, genannt } = kost1Korrektur(u);

  const NACHHER = { PV: 19_350, LEHRE: 1_900 };
  const JE_BETRIEB = { PV: [105_000, 19_350], LEHRE: [10_000, 1_900], zusammen: [115_000, 21_250] };
  const NICHTS = { PV: [0, 0], LEHRE: [0, 0], zusammen: [0, 0] };
  /** Ohne Zahlung steht die Steuer bei Soll auf „Umsatzsteuer“, bei Ist auf „Umsatzsteuer nicht fällig“ */
  const unbezahlt = ({ versteuerung }: Fall, stand: Record<string, number>) =>
    versteuerung === "soll" ? { faellig: stand, nichtFaellig: {} } : { faellig: {}, nichtFaellig: stand };

  async function storniere(id: string) {
    await u.invoices.cancelInvoice("test-user", id, "2026-10-10");
    return u.sql<{ id: string; gross: number }[]>`select id, gross::int from invoices where kind = 'storno' order by number`;
  }

  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: ohne Zahlung, danach das Storno",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, OHNE, SIEBEN]);
      await korrektur(id, NACHGETRAGEN);
      expect(await steuer()).toEqual(unbezahlt(fall, NACHHER));
      expect(await kennzahlen()).toEqual(fall.versteuerung === "soll" ? JE_BETRIEB : NICHTS);
      expect(await einnahmen()).toEqual({});
      expect(await genannt()).toEqual([]);
      await storniere(id);
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
      expect(await kennzahlen()).toEqual(NICHTS);
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  // Bei Bilanzierung trägt „nicht fällig“ mit Leistungsdatum keine KOST1 (advanceBalancePlan), die fällige Steuer schon
  it.each(FAELLE.filter((f) => f.versteuerung === "soll"))(
    "GmbH, $kontenrahmen/soll, Leistung $leistung: die Umsatzsteuer steht bei der neuen Kostenstelle",
    async (fall) => {
      await firma(fall);
      await u.sql`update company set rechtsform = 'gmbh', mehrere_betriebe = false`;
      await korrektur(await rechnung([PV, OHNE, SIEBEN]), NACHGETRAGEN);
      expect((await steuer()).faellig).toEqual(NACHHER);
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  // Bis zur Rückzahlung bleiben die 3,50 € zu 7 % stehen (§ 17 Abs. 1 Satz 1 UStG); zu 19 % gibt es nichts zurückzuzahlen
  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: voll bezahlt, dann die Korrektur erstattet",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, OHNE, SIEBEN]);
      await zahle(id, 141_600, "2026-09-05");
      const korrekturId = await korrektur(id, NACHGETRAGEN);
      expect((await steuer()).faellig).toEqual({ PV: 19_700, ...(fall.versteuerung === "soll" ? { LEHRE: 1_900 } : { ohne: 1_900 }) });
      await zahle(korrekturId, -5_350, "2026-10-05");
      expect(await steuer()).toEqual({ faellig: NACHHER, nichtFaellig: {} });
      expect(await kennzahlen()).toEqual(JE_BETRIEB);
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 115_000, vereinnahmteUst: 21_250 });
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  // Beide heben sich zu 19 % nur fast auf: Nach dem Verhältnis zur kleinen Summe geteilt, läge die Steuer bei der falschen KOST1
  const FAST: { name: string; ohne: Position; neu: Position; nachlass: number; steuerNeu: number }[] = [
    { name: "10,03 € Nachlass", ohne: { netto: 500_000, satz: 1900 }, neu: { netto: 498_997, satz: 1900, kost1: "PV" }, nachlass: 1_194, steuerNeu: 94_809 },
    { name: "0,01 € Nachlass", ohne: { netto: 500_000, satz: 1900 }, neu: { netto: 499_999, satz: 1900, kost1: "PV" }, nachlass: 1, steuerNeu: 95_000 },
  ];
  it.each(FAELLE.flatMap((fall) => FAST.map((fast) => ({ ...fall, ...fast }))))(
    "$kontenrahmen/$versteuerung, Leistung $leistung: Kostenstelle nachgetragen mit $name",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([fall.ohne]);
      const korrekturId = await korrektur(id, [minus(fall.ohne), fall.neu]);
      expect(await steuer()).toEqual(unbezahlt(fall, { PV: fall.steuerNeu }));
      await verrechne(id, korrekturId, fall.nachlass);
      await zahle(id, 595_000 - fall.nachlass, "2026-10-05");
      expect(await steuer()).toEqual({ faellig: { PV: fall.steuerNeu }, nichtFaellig: {} });
      const summe = [fall.neu.netto, fall.steuerNeu];
      expect(await kennzahlen()).toEqual({ PV: summe, LEHRE: [0, 0], zusammen: summe });
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  // Nur die 1,91 € auf den Nachlass bleiben bis zur Rückzahlung bei der alten KOST1, nicht die Steuer auf den umgehängten Umsatz
  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: Kostenstelle mit Nachlass nachgetragen, voll bezahlt, dann erstattet",
    async (fall) => {
      const { ohne, neu, nachlass, steuerNeu } = FAST[0]!;
      await firma(fall);
      const id = await rechnung([ohne]);
      await zahle(id, 595_000, "2026-09-05");
      const korrekturId = await korrektur(id, [minus(ohne), neu]);
      expect((await steuer()).faellig).toEqual(fall.versteuerung === "soll" ? { PV: steuerNeu, ohne: 191 } : { ohne: 95_000 });
      await zahle(korrekturId, -nachlass, "2026-10-05");
      expect(await steuer()).toEqual({ faellig: { PV: steuerNeu }, nichtFaellig: {} });
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  it.each(FAELLE.filter((f) => f.kontenrahmen === "SKR04"))(
    "$versteuerung, Leistung $leistung: Zahlung aufgehoben, dann storniert",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, OHNE, SIEBEN]);
      await korrektur(id, NACHGETRAGEN);
      await zahle(id, 141_600, "2026-10-05");
      const [zahlung] = await u.sql<{ id: string }[]>`select id from allocations where invoice_id = ${id}`;
      await u.bank.reverseAllocation(actor, zahlung!.id, "2026-10-06");
      await storniere(id);
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    },
    60_000,
  );

  /** Kz 87 aus September bis Dezember 2026 je Betrieb */
  async function kz87() {
    const { betriebeUmsatzsteuer } = await import("./betriebe-umsatzsteuer.ts");
    const berichte = await Promise.all([9, 10, 11, 12].map((month) => betriebeUmsatzsteuer({ year: 2026, month })));
    const summe = (name: string) => berichte.reduce((s, b) => s + b!.gruppen.find((g) => g.name === name)!.kennzahlen.kz87, 0);
    return { PV: summe("PV"), LEHRE: summe("LEHRE") };
  }

  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: Umsatz zu 0 % umgehängt",
    async (fall) => {
      await firma(fall);
      const [ohne, lehre] = [OHNE, LEHRE].map((p): Position => ({ ...p, satz: 0 }));
      const id = await rechnung([PV, ohne!, SIEBEN]);
      await zahle(id, 119_000 + 10_000 + 10_700, "2026-09-05");
      await zahle(await korrektur(id, [minus(ohne!), lehre!, { ...SIEBEN, netto: -5_000 }]), -5_350, "2026-10-05");
      expect(await kz87()).toEqual({ PV: 0, LEHRE: 10_000 });
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  it.each(FAELLE.filter((f) => f.versteuerung === "soll" && f.leistung))(
    "$kontenrahmen: korrigiert vor der Leistung, wechselt die Steuer erst mit ihr",
    async (fall) => {
      await firma({ ...fall, leistung: "2026-10-01" });
      await korrektur(await rechnung([PV, OHNE, SIEBEN]), NACHGETRAGEN);
      expect(await steuer()).toEqual({ faellig: NACHHER, nichtFaellig: {} });
      const tage = await u.sql`select distinct e.date::text as tag from journal_entries e join journal_lines l on l.entry_id = e.id
        where l.account in ${u.sql(Object.values(ACCOUNTS[u.kr].ust))}`;
      expect(tage.map(({ tag }) => tag)).toEqual(["2026-10-01"]);
    },
    60_000,
  );

  // So hat die Korrektur früher gebucht: zu 19 % ohne Steuerzeile. Ihr Storno gleicht genau das aus, sonst bliebe je KOST1 etwas stehen
  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: Storno einer Korrektur, die ohne die Steuer je KOST1 gebucht ist",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, OHNE, SIEBEN]);
      await korrektur(id, NACHGETRAGEN);
      const steuerkonten = [ACCOUNTS[u.kr].ust[1900], ACCOUNTS[u.kr].ustNichtFaellig[1900]];
      await u.sql.begin((tx) =>
        tamper(
          tx,
          () => tx`delete from journal_lines l using journal_entries e where e.id = l.entry_id and e.date = '2026-09-10' and l.account in ${tx(steuerkonten)}`,
        ),
      );
      expect(await steuer()).toEqual(unbezahlt(fall, { PV: 19_350, ohne: 1_900 }));
      await storniere(id);
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    },
    60_000,
  );

  it("eine Zahlung auf die Korrektur wiegt je KOST1 die Steuer, die sie gebucht hat", async () => {
    const { db } = await import("../../db/index.ts");
    const { gewichteNachVerrechnungen } = await import("../rechnungen/rechnung-kost1.ts");
    await firma({ kontenrahmen: "SKR04", versteuerung: "ist", leistung: null });
    const { ohne, neu, steuerNeu } = FAST[0]!;
    const korrekturId = await korrektur(await rechnung([ohne]), [minus(ohne), neu]);
    expect((await gewichteNachVerrechnungen(db, korrekturId)).steuer.get(1900)).toEqual([
      { kost1: "PV", betrag: steuerNeu },
      { kost1: null, betrag: -95_000 },
    ]);
  }, 60_000);

  it.each(FAELLE.filter((f) => f.kontenrahmen === "SKR03"))(
    "$versteuerung, Leistung $leistung: DATEV bekommt den umgehängten Erlös, zum Steuersatz keine Steuerzeile",
    async (fall) => {
      await firma(fall);
      await u.sql`update company set datev_berater_nr = '29098', datev_mandant_nr = '55003'`;
      const id = await rechnung([PV, OHNE, SIEBEN]);
      await korrektur(id, NACHGETRAGEN);
      const { datevExport } = await import("./datev-export.ts");
      const { bookings } = parseDatevBuchungsstapel((await datevExport(2026)).bytes);
      const korrigiert = bookings.filter((b) => b.date === "2026-09-10");
      const zu19 = korrigiert.filter((b) => [b.account, b.contraAccount].some((konto) => ["8400", "1776", "1766"].includes(konto)));
      expect(zu19.map((b) => [b.account, b.contraAccount, b.amount, b.costCenter1])).toEqual([["8400", "8400", 10_000, "LEHRE"]]);
    },
    60_000,
  );
});
