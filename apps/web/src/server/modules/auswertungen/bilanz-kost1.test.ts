// Umsatzsteuer je KOST1 einer Rechnung mit Leistungsdatum bei Bilanzierung (#4242)
import { ACCOUNTS } from "@haben/core";
import { parseDatevBuchungsstapel } from "@haben/import";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { tamper } from "./test-anhaengbar.ts";
import { type Fall, FAELLE, kost1Korrektur, LEHRE, minus, OHNE, PV } from "./test-kost1-korrektur.ts";
import { actor, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Mit Leistungsdatum bucht die Rechnung bei Bilanzierung nichts selbst: Ihre Erlöse und „Umsatzsteuer nicht fällig“ stehen in der
 * Abgrenzung (advanceBalancePlan), die Steuer bucht der Anzahlungsplan. Rechnung über 1.000,00 € „PV“ und 100,00 € „LEHRE“ zu 19 %.
 */

const MIT_LEISTUNG = FAELLE.filter((f) => f.leistung);
/** Jeder Kontenrahmen und jede Versteuerung einmal; der Kontenrahmen ändert nur die Kontonummern */
const JE_EINMAL = MIT_LEISTUNG.filter((f) => f.kontenrahmen === (f.versteuerung === "ist" ? "SKR03" : "SKR04"));
const BEIDE = { PV: 19_000, LEHRE: 1_900 };

describe.skipIf(!testDatabaseUrl)("Umsatzsteuer je KOST1 bei Bilanzierung mit Leistungsdatum (Postgres, #4242)", () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, steuer, zahle, verrechne, genannt, kennzahlen, steuerkonten } = kost1Korrektur(u);

  async function gmbh(fall: Fall) {
    await firma(fall);
    await u.sql`update company set rechtsform = 'gmbh', mehrere_betriebe = false`;
  }

  /** Den Einstieg sperren Trigger ohne geprüfte Eröffnung; hier zählt nur, was die Rechnung daraus macht */
  async function bilanzierendesEinzelunternehmen(fall: Fall) {
    await firma(fall);
    await u.sql.begin((tx) => tamper(tx, () => tx`update company set bilanz_ab_jahr = 2026, bilanz_einstieg = 'direkt'`));
  }

  const buche = (kind: "skonto" | "forderungsausfall", invoiceId: string, amount: number, date = "2026-10-05") =>
    u.bank.writeOff(actor, { kind, invoiceId, date, amount });
  const storniere = (id: string) => u.invoices.cancelInvoice(actor, id, "2026-10-10");

  /** „Umsatzsteuer nicht fällig“ trägt nirgends eine KOST1, nicht nur in der Summe */
  async function nichtFaelligOhneKost1() {
    const [row] = await u.sql<{ n: number }[]>`
      select count(*)::int as n from journal_lines where kost1 is not null and account in ${u.sql(Object.values(ACCOUNTS[u.kr].ustNichtFaellig))}`;
    expect(row!.n).toBe(0);
  }

  /** Die Fälle der Tabelle aus #4242 (`ausIssue`) laufen mit jedem Kontenrahmen bei Ist und Soll */
  const ERLEDIGT: { name: string; ausIssue?: true; faellig: Record<string, number>; ablauf: (id: string) => Promise<unknown> }[] = [
    { name: "voll bezahlt", ausIssue: true, faellig: BEIDE, ablauf: (id) => zahle(id, 130_900, "2026-10-06") },
    { name: "vor der Leistung bezahlt", faellig: BEIDE, ablauf: (id) => zahle(id, 130_900, "2026-08-20") },
    {
      name: "in Raten bezahlt",
      faellig: BEIDE,
      ablauf: async (id) => {
        await zahle(id, 50_001, "2026-10-06");
        await zahle(id, 80_899, "2026-11-06");
      },
    },
    {
      name: "Skonto, dann der Rest bezahlt",
      ausIssue: true,
      faellig: { PV: 17_100, LEHRE: 1_710 },
      ablauf: async (id) => {
        await buche("skonto", id, 13_090);
        await zahle(id, 117_810, "2026-10-06");
      },
    },
    {
      name: "bezahlt, der Rest fällt aus",
      faellig: { PV: 9_500, LEHRE: 950 },
      ablauf: async (id) => {
        await zahle(id, 65_450, "2026-10-04");
        await buche("forderungsausfall", id, 65_450);
      },
    },
    { name: "storniert", ausIssue: true, faellig: {}, ablauf: storniere },
    {
      name: "bezahlt, storniert, in zwei Teilen erstattet",
      faellig: {},
      ablauf: async (id) => {
        await zahle(id, 130_900, "2026-09-05");
        const storno = await storniere(id);
        await zahle(storno.id, -50_001, "2026-10-20");
        await zahle(storno.id, -80_899, "2026-10-21");
      },
    },
    {
      name: "Korrektur verrechnet, der Rest bezahlt",
      faellig: { PV: 19_000 },
      ablauf: async (id) => {
        await verrechne(id, await korrektur(id), 11_900);
        await zahle(id, 119_000, "2026-10-06");
      },
    },
    {
      name: "bezahlt, Korrektur erstattet",
      faellig: { PV: 19_000 },
      ablauf: async (id) => {
        await zahle(id, 130_900, "2026-09-05");
        await zahle(await korrektur(id), -11_900, "2026-10-06");
      },
    },
    {
      // Was das Skonto bei „LEHRE“ gemindert hat, bleibt dort stehen, wie bei EÜR
      name: "Skonto, Korrektur verrechnet, der Rest bezahlt",
      faellig: { PV: 17_100, LEHRE: -190 },
      ablauf: async (id) => {
        await buche("skonto", id, 13_090, "2026-09-05");
        await verrechne(id, await korrektur(id), 11_900);
        await zahle(id, 105_910, "2026-10-06");
      },
    },
  ];

  it.each(ERLEDIGT.flatMap((erledigt) => (erledigt.ausIssue ? MIT_LEISTUNG : JE_EINMAL).map((fall) => ({ ...fall, ...erledigt }))))(
    "GmbH, $kontenrahmen/$versteuerung: $name",
    async (fall) => {
      await gmbh(fall);
      await fall.ablauf(await rechnung());
      expect(await steuer()).toEqual({ faellig: fall.faellig, nichtFaellig: {} });
      await nichtFaelligOhneKost1();
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  // Den Satz zu 7 % gibt es nur in der Korrektur, nicht in den Erlösen der Rechnung (#4223)
  it.each(JE_EINMAL)("GmbH, $kontenrahmen/$versteuerung: Korrektur auf einen neuen Steuersatz", async (fall) => {
    await gmbh(fall);
    const id = await rechnung([PV, LEHRE, OHNE]);
    await zahle(id, 142_800, "2026-09-05");
    const siebenProzent = [LEHRE, OHNE].map((p) => ({ ...p, satz: 700 as const }));
    await zahle(await korrektur(id, [minus(LEHRE), minus(OHNE), ...siebenProzent]), -2_400, "2026-10-05");
    expect(await steuer()).toEqual({ faellig: { PV: 19_000, LEHRE: 700, ohne: 700 }, nichtFaellig: {} });
    await nichtFaelligOhneKost1();
  });

  it.each(MIT_LEISTUNG)("GmbH, $kontenrahmen/$versteuerung: noch offen", async (fall) => {
    await gmbh(fall);
    await rechnung();
    expect(await steuer()).toEqual(fall.versteuerung === "soll" ? { faellig: BEIDE, nichtFaellig: {} } : { faellig: {}, nichtFaellig: { ohne: 20_900 } });
    await nichtFaelligOhneKost1();
  });

  it.each(MIT_LEISTUNG.filter((f) => f.kontenrahmen === "SKR03"))(
    "SKR03/$versteuerung: DATEV bekommt die Steuer je Buchung in einem Satz",
    async (fall) => {
      await gmbh(fall);
      await u.sql`update company set datev_berater_nr = '29098', datev_mandant_nr = '55003'`;
      const id = await rechnung();
      await buche("skonto", id, 13_090);
      await zahle(id, 117_810, "2026-10-06");
      const { datevExport } = await import("./datev-export.ts");
      const { bookings } = parseDatevBuchungsstapel((await datevExport(2026)).bytes);
      const umbuchungen = bookings.filter((b) => [b.account, b.contraAccount].sort().join() === "1766,1776");
      expect(umbuchungen.map(({ amount }) => amount)).toEqual(fall.versteuerung === "ist" ? [18_810] : [20_900, 2_090]);
    },
    60_000,
  );

  describe("bilanzierendes Einzelunternehmen mit zwei Betrieben", () => {
    const NICHTS = { PV: [0, 0], LEHRE: [0, 0], zusammen: [0, 0] };

    it.each(JE_EINMAL)("$kontenrahmen/$versteuerung: Skonto und Zahlung zählen bei ihrem Betrieb", async (fall) => {
      await bilanzierendesEinzelunternehmen(fall);
      const id = await rechnung();
      await buche("skonto", id, 13_090);
      await zahle(id, 117_810, "2026-10-06");
      expect(await kennzahlen()).toEqual({ PV: [90_000, 17_100], LEHRE: [9_000, 1_710], zusammen: [99_000, 18_810] });
    });

    it.each(JE_EINMAL)("$kontenrahmen/$versteuerung: nach dem Storno bleibt bei keinem Betrieb etwas stehen", async (fall) => {
      await bilanzierendesEinzelunternehmen(fall);
      await storniere(await rechnung());
      expect(await kennzahlen()).toEqual(NICHTS);
    });
  });

  // Vor #4242 trug die Umsatzsteuer aus Zahlung und Skonto keine KOST1. Das bleibt so gebucht; was es zurücknimmt, tut es ohne KOST1
  describe("früher ohne KOST1 gebucht", () => {
    /** Nimmt den schon gebuchten Steuerzeilen nach dem Rechnungsdatum die KOST1 */
    const ohneKost1 = () =>
      u.sql.begin((tx) =>
        tamper(
          tx,
          () => tx`update journal_lines l set kost1 = null, euer_gruppierung = null from journal_entries e
            where e.id = l.entry_id and l.account in ${tx(steuerkonten())} and e.date > '2026-09-01'`,
        ),
      );

    it.each(MIT_LEISTUNG.filter((f) => f.versteuerung === "ist"))("$kontenrahmen/ist: die Restzahlung trägt sie, das Gebuchte bleibt", async (fall) => {
      await gmbh(fall);
      const id = await rechnung();
      await zahle(id, 65_450, "2026-09-05");
      await ohneKost1();
      expect((await steuer()).faellig).toEqual({ ohne: 10_450 });
      await zahle(id, 65_450, "2026-10-05");
      expect(await steuer()).toEqual({ faellig: { ohne: 10_450, PV: 9_500, LEHRE: 950 }, nichtFaellig: {} });
      const storno = await storniere(id);
      // Die erste Erstattung nimmt das Alte ganz zurück, die zweite darf es nicht noch einmal zählen
      await zahle(storno.id, -80_000, "2026-10-20");
      await zahle(storno.id, -50_900, "2026-10-21");
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    });

    it.each(MIT_LEISTUNG.filter((f) => f.versteuerung === "ist"))("$kontenrahmen/ist: ebenso, wenn ein Erlös keine KOST1 trägt", async (fall) => {
      await gmbh(fall);
      const id = await rechnung([PV, LEHRE, OHNE]);
      await zahle(id, 71_400, "2026-09-05");
      await ohneKost1();
      await zahle(id, 71_400, "2026-10-05");
      expect((await steuer()).faellig).toEqual({ ohne: 11_400 + 950, PV: 9_500, LEHRE: 950 });
      const storno = await storniere(id);
      await zahle(storno.id, -80_000, "2026-10-20");
      await zahle(storno.id, -62_800, "2026-10-21");
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    });

    it("SKR03/ist: trägt ein Erlös keine KOST1, gleicht die Zahlung nach einer Korrektur das Alte aus", async () => {
      await gmbh({ kontenrahmen: "SKR03", versteuerung: "ist", leistung: "2026-09-01" });
      const id = await rechnung([PV, LEHRE, OHNE]);
      await zahle(id, 71_400, "2026-09-05");
      await ohneKost1();
      await verrechne(id, await korrektur(id), 11_900);
      await zahle(id, 59_500, "2026-10-05");
      expect(await steuer()).toEqual({ faellig: { PV: 19_000, ohne: 1_900 }, nichtFaellig: {} });
    });

    it.each(MIT_LEISTUNG.filter((f) => f.versteuerung === "ist"))("$kontenrahmen/ist: eine Korrektur erstattet ohne KOST1", async (fall) => {
      await gmbh(fall);
      const id = await rechnung();
      await zahle(id, 130_900, "2026-09-05");
      await ohneKost1();
      await zahle(await korrektur(id, [minus(LEHRE)]), -11_900, "2026-10-05");
      expect(await steuer()).toEqual({ faellig: { ohne: 19_000 }, nichtFaellig: {} });
    });

    it.each(MIT_LEISTUNG.filter((f) => f.versteuerung === "ist"))("$kontenrahmen/ist: die Zahlung nach der Korrektur trägt den Rest", async (fall) => {
      await gmbh(fall);
      const id = await rechnung();
      await zahle(id, 65_450, "2026-09-05");
      await ohneKost1();
      await verrechne(id, await korrektur(id), 11_900);
      await zahle(id, 53_550, "2026-10-05");
      expect(await steuer()).toEqual({ faellig: { ohne: 10_450, PV: 8_550 }, nichtFaellig: {} });
    });

    it.each(MIT_LEISTUNG.filter((f) => f.versteuerung === "soll"))(
      "$kontenrahmen/soll: eine Korrektur nach dem Skonto mindert nur ihre KOST1",
      async (fall) => {
        await gmbh(fall);
        const id = await rechnung();
        await buche("skonto", id, 13_090, "2026-09-05");
        await ohneKost1();
        await korrektur(id);
        expect((await steuer()).faellig).toEqual({ PV: 19_000, ohne: -2_090 });
      },
    );

    it.each(MIT_LEISTUNG.filter((f) => f.versteuerung === "soll"))("$kontenrahmen/soll: ein aufgehobenes Skonto geht genau zurück", async (fall) => {
      await gmbh(fall);
      const id = await rechnung([PV, LEHRE]);
      await buche("skonto", id, 13_090);
      await ohneKost1();
      expect((await steuer()).faellig).toEqual({ ...BEIDE, ohne: -2_090 });
      const [skonto] = await u.sql<{ id: string }[]>`select id from write_offs where invoice_id = ${id}`;
      await u.bank.reverseWriteOff(actor, skonto!.id, "2026-10-06");
      expect(await steuer()).toEqual({ faellig: BEIDE, nichtFaellig: {} });
    });
  });
});
