import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, umgebung } from "./test-korrektur-ausbuchung.ts";
import { neuerSatz } from "./test-neuer-satz.ts";

/*
 * Skonto oder Forderungsausfall neben einer Korrektur (#3907): Die EÜR teilt die Einnahmen so in Entgelt und Umsatzsteuer auf wie
 * die Voranmeldung. Rechnung über 1.000,00 € zu 19 % und 100,00 € zu 7 % (1.297,00 €), die Korrektur nimmt die zweite Position
 * zurück (−107,00 €).
 */

const LEISTUNG = { serviceFrom: "2026-08-01", serviceTo: "2026-08-31" };
const OHNE_LEISTUNGSDATUM = { name: "ohne Leistungsdatum", angaben: undefined };
const RAHMEN = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) =>
  [OHNE_LEISTUNGSDATUM, { name: "mit Leistungsdatum", angaben: LEISTUNG }].map((leistung) => ({ kontenrahmen, ...leistung })),
);

describe.skipIf(!testDatabaseUrl)("EÜR nach Korrektur und Ausbuchung (Postgres, #3907)", () => {
  const u = umgebung();
  const { beleg, verrechne, zahle, voranmeldung, einnahmen } = neuerSatz(u);

  const rechnung = (angaben?: typeof LEISTUNG, datum = "2026-09-01") =>
    beleg(
      [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ],
      datum,
      undefined,
      angaben,
    );
  const korrektur = (id: string, datum = "2026-09-10", netto = 10_000) => beleg([{ netto: -netto, satz: 700 }], datum, id);
  const ausbuchen = (kind: "skonto" | "forderungsausfall", invoiceId: string, amount: number, date: string) =>
    u.bank.writeOff(actor, { kind, invoiceId, amount, date });

  /** Skonto 35,70 € bei offener Korrektur, danach verrechnet und der Rest bezahlt */
  async function skontoVorVerrechnung(angaben?: typeof LEISTUNG) {
    const id = await rechnung(angaben);
    const korrekturId = await korrektur(id);
    await ausbuchen("skonto", id, 3_570, "2026-09-12");
    await verrechne(id, korrekturId, 10_700);
    await zahle(id, 115_430, "2026-10-06");
  }

  /** Teilzahlung vor der Korrektur, danach Skonto 7,02 € und der Rest, verrechnet erst am Schluss */
  async function verrechnetNachRestzahlung(angaben?: typeof LEISTUNG) {
    const id = await rechnung(angaben);
    await zahle(id, 59_500, "2026-09-05");
    const korrekturId = await korrektur(id);
    await ausbuchen("skonto", id, 702, "2026-10-05");
    await zahle(id, 58_798, "2026-10-06");
    await verrechne(id, korrekturId, 10_700, "2026-11-02");
  }

  /** Teilzahlung vor der Korrektur, der ganze Rest fällt aus, verrechnet erst danach */
  async function verrechnetNachAusfall(angaben?: typeof LEISTUNG) {
    const id = await rechnung(angaben);
    await zahle(id, 59_500, "2026-09-05");
    const korrekturId = await korrektur(id);
    await ausbuchen("forderungsausfall", id, 59_500, "2026-10-05");
    await verrechne(id, korrekturId, 10_700, "2026-11-02");
  }

  /** Wie verrechnetNachAusfall, aber verrechnet, bevor der Rest ausfällt */
  async function verrechnetVorAusfall(angaben?: typeof LEISTUNG) {
    const id = await rechnung(angaben);
    await zahle(id, 59_500, "2026-09-05");
    await verrechne(id, await korrektur(id), 10_700);
    await ausbuchen("forderungsausfall", id, 59_500, "2026-10-05");
  }

  /** Skonto 35,70 € bei offener Korrektur, die Rechnung voll bezahlt, die Korrektur erstattet statt verrechnet */
  async function korrekturErstattet(angaben?: typeof LEISTUNG) {
    const id = await rechnung(angaben);
    const korrekturId = await korrektur(id);
    await ausbuchen("skonto", id, 3_570, "2026-09-12");
    await zahle(id, 126_130, "2026-10-06");
    await zahle(korrekturId, -10_700, "2026-10-08");
  }

  /** Skonto 20,00 € auf beide Sätze und eine Teilzahlung, danach gleicht eine Korrektur über 53,50 € den Rest aus */
  async function skontoVorKorrektur(angaben?: typeof LEISTUNG) {
    const id = await rechnung(angaben);
    await ausbuchen("skonto", id, 2_000, "2026-09-05");
    await zahle(id, 122_350, "2026-09-06");
    await verrechne(id, await korrektur(id, "2026-09-10", 5_000), 5_350);
  }

  /** Skonto 35,70 € zwischen zwei Korrekturen über 53,50 € und 51,36 €, beide danach verrechnet, dann der Rest bezahlt */
  async function skontoZwischenKorrekturen(angaben?: typeof LEISTUNG) {
    const id = await rechnung(angaben);
    const erste = await korrektur(id, "2026-09-10", 5_000);
    await ausbuchen("skonto", id, 3_570, "2026-09-12");
    const zweite = await korrektur(id, "2026-09-13", 4_800);
    await verrechne(id, erste, 5_350);
    await verrechne(id, zweite, 5_136);
    await zahle(id, 115_644, "2026-10-06");
  }

  /** Entgelt und Umsatzsteuer aus den Voranmeldungen August bis Dezember */
  async function gemeldet() {
    const monate = await Promise.all([8, 9, 10, 11, 12].map(voranmeldung));
    const summe = (key: "kz81" | "kz86" | "tax81" | "tax86") => monate.reduce((s, m) => s + m[key], 0);
    return { einnahmenSteuerpflichtig: summe("kz81") + summe("kz86"), vereinnahmteUst: summe("tax81") + summe("tax86") };
  }

  // `ist: null`: Der Betrag hängt daran, wie die Zahlung gebucht ist (#3906); es zählt nur, dass die EÜR ihn übernimmt
  const FAELLE = [
    // 1.000,00 € / 190,00 € minus Skonto 30,00 € / 5,70 €
    { fall: "1: Skonto, verrechnet, Rest bezahlt", ablauf: skontoVorVerrechnung, soll: [97_000, 18_430], ist: [97_000, 18_430] },
    // 1.000,00 € / 190,00 € minus Skonto 5,90 € / 1,12 €. Ist meldet die Zahlungen, die Berichtigung der ersten fehlt dort (#3889)
    { fall: "2: Teilzahlung, Skonto, Rest bezahlt, verrechnet", ablauf: verrechnetNachRestzahlung, soll: [99_410, 18_888], ist: null },
    // 1.000,00 € / 190,00 € minus Ausfall 500,00 € / 95,00 €
    { fall: "3: Teilzahlung, Rest fällt aus, verrechnet", ablauf: verrechnetNachAusfall, soll: [50_000, 9_500], ist: [50_463, 9_037] },
    { fall: "4: Teilzahlung, verrechnet, Rest fällt aus", ablauf: verrechnetVorAusfall, soll: [50_000, 9_500], ist: [50_463, 9_037] },
    { fall: "5: Skonto, Rechnung bezahlt, Korrektur erstattet", ablauf: korrekturErstattet, soll: [97_000, 18_430], ist: null },
    // 1.050,00 € / 193,50 € minus Skonto 16,96 € / 3,04 €
    { fall: "6: Skonto und Teilzahlung, dann die Korrektur", ablauf: skontoVorKorrektur, soll: [103_304, 19_046], ist: [103_767, 18_583] },
    // 1.002,00 € / 190,14 € minus Skonto 30,14 € / 5,56 €
    { fall: "7: Skonto zwischen zwei Korrekturen", ablauf: skontoZwischenKorrekturen, soll: [97_186, 18_458], ist: [97_186, 18_458] },
  ] as const;

  it.each(FAELLE.flatMap((fall) => (["soll", "ist"] as const).flatMap((versteuerung) => RAHMEN.map((rahmen) => ({ ...fall, versteuerung, ...rahmen })))))(
    "$kontenrahmen/$versteuerung, $name, Fall $fall",
    async ({ kontenrahmen, versteuerung, ablauf, angaben, ...fall }) => {
      await firma(u, { kontenrahmen, versteuerung });
      await ablauf(angaben);
      const euer = await einnahmen();
      const erwartet = fall[versteuerung];
      if (erwartet) expect(euer).toEqual({ einnahmenSteuerpflichtig: erwartet[0], vereinnahmteUst: erwartet[1] });
      // Mit Leistungsdatum stimmt die Voranmeldung erst mit #3893 (#3820)
      if (!angaben || !erwartet) expect(euer).toEqual(await gemeldet());
    },
    60_000,
  );

  describe("Zeitpunkt und Aufhebung", () => {
    const VERSTEUERUNG = ["soll", "ist"] as const;

    /** 595,00 € bezahlt, Korrektur, dann fällt der offene Rest aus, alles 2025 */
    async function ausfall2025() {
      const id = await rechnung(undefined, "2025-11-03");
      await zahle(id, 59_500, "2025-11-10");
      const korrekturId = await korrektur(id, "2025-11-20");
      await ausbuchen("forderungsausfall", id, 59_500, "2025-12-05");
      return { id, korrekturId };
    }
    async function hebeAusbuchungAuf(date: string) {
      const [row] = await u.sql<{ id: string }[]>`select id from write_offs where reverses_id is null`;
      await u.bank.reverseWriteOff(actor, row!.id, date);
    }
    const GEZAHLT = { einnahmenSteuerpflichtig: 50_463, vereinnahmteUst: 9_037 };

    it.each(
      VERSTEUERUNG.flatMap((versteuerung) =>
        (["SKR03", "SKR04"] as const).flatMap((alt) => (["SKR03", "SKR04"] as const).map((neu) => ({ versteuerung, alt, neu }))),
      ),
    )(
      "$versteuerung, $alt, im neuen Jahr $neu: Die Verrechnung im neuen Jahr lässt das alte, wie es war",
      async ({ versteuerung, alt, neu }) => {
        await firma(u, { kontenrahmen: alt, versteuerung });
        const { id, korrekturId } = await ausfall2025();
        expect(await einnahmen(2025)).toEqual(GEZAHLT);
        await firma(u, { kontenrahmen: neu, versteuerung });
        const verrechnung = await verrechne(id, korrekturId, 10_700, "2026-01-15");
        expect(await einnahmen(2025)).toEqual(GEZAHLT);
        expect(await einnahmen(2026)).toEqual(versteuerung === "soll" ? { einnahmenSteuerpflichtig: -463, vereinnahmteUst: 463 } : {});
        // Aufgehoben im selben Jahr hebt sich beides auf
        await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-02-10", "Irrtum");
        expect(await einnahmen(2025)).toEqual(GEZAHLT);
        expect(await einnahmen(2026)).toEqual({});
      },
      60_000,
    );

    it.each(VERSTEUERUNG)("%s: Fällt im neuen Jahr eine aufgehobene Zahlung aus, bleibt das alte, wie es war", async (versteuerung) => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung });
      const id = await rechnung(undefined, "2025-11-03");
      const korrekturId = await korrektur(id, "2025-11-20");
      await zahle(id, 107_100, "2025-12-01");
      await zahle(id, 11_900, "2025-12-02");
      await verrechne(id, korrekturId, 10_700, "2025-12-05");
      const bezahlt = await einnahmen(2025);
      expect(bezahlt).toEqual({ einnahmenSteuerpflichtig: 100_925, vereinnahmteUst: 18_075 });
      const [zahlung] = await u.sql<{ id: string }[]>`select id from allocations where amount = 11900`;
      await u.bank.reverseAllocation(actor, zahlung!.id, "2026-01-20");
      await ausbuchen("forderungsausfall", id, 11_900, "2026-02-05");
      expect(await einnahmen(2025)).toEqual(bezahlt);
      // Bei Soll bleiben über beide Jahre 900,00 € und 171,00 €, wie gemeldet
      if (versteuerung === "soll") expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 90_000 - 100_925, vereinnahmteUst: 17_100 - 18_075 });
    });

    it.each(VERSTEUERUNG)("%s: Storno nach aufgehobener Verrechnung und Ausbuchung, erstattet: keine Einnahmen", async (versteuerung) => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung });
      const id = await rechnung();
      await zahle(id, 59_500, "2026-09-05");
      const verrechnung = await verrechne(id, await korrektur(id), 10_700);
      await ausbuchen("forderungsausfall", id, 59_500, "2026-10-05");
      await hebeAusbuchungAuf("2026-10-06");
      expect(await einnahmen()).toEqual(GEZAHLT);
      await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-10-07", "Auftrag geplatzt");
      const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-10");
      await zahle(storno.id, -59_500, "2026-10-12");
      expect(await einnahmen()).toEqual({});
    });

    it.each(VERSTEUERUNG)("%s: Ausbuchung aufgehoben, der Rest doch noch bezahlt", async (versteuerung) => {
      await firma(u, { kontenrahmen: "SKR04", versteuerung });
      const id = await rechnung();
      await zahle(id, 59_500, "2026-09-05");
      await verrechne(id, await korrektur(id), 10_700);
      await ausbuchen("forderungsausfall", id, 59_500, "2026-10-05");
      await hebeAusbuchungAuf("2026-10-06");
      await zahle(id, 59_500, "2026-10-20");
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 100_000, vereinnahmteUst: 19_000 });
      expect(await gemeldet()).toEqual({ einnahmenSteuerpflichtig: 100_000, vereinnahmteUst: 19_000 });
    });

    it("der Monat der Verrechnung zeigt die Berichtigung, Summe und Gewinn bleiben", async () => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
      await verrechnetNachAusfall();
      const { euerAusJournal } = await import("./euer-journal.ts");
      const { monate, summe } = await euerAusJournal(2026);
      expect(monate[8]!.zeilen).toMatchObject({ einnahmenSteuerpflichtig: 50_463, vereinnahmteUst: 9_037 });
      expect(monate[10]!.zeilen).toMatchObject({ einnahmenSteuerpflichtig: -463, vereinnahmteUst: 463 });
      expect(Object.values(summe.zeilen).reduce((s, betrag) => s + betrag, 0)).toBe(59_500);
      expect((await u.reports.euerForYear(2026)).gewinn).toBe(59_500);
      // Die Auswertung nach Kostenstellen führt zur Buchung der Verrechnung
      const { kostenstellenEuer } = await import("./kostenstellen-euer.ts");
      const { db } = await import("../../db/index.ts");
      const november = await kostenstellenEuer("2026-11-01", "2026-11-30", "kost1", db);
      const [buchung] = await u.sql`select e.id, e.description from journal_entries e join invoice_settlements s on s.id = e.source_id where s.amount > 0`;
      expect(november.map(({ konto, betrag }) => [konto, betrag])).toEqual([
        ["8400", 4_125],
        ["1776", 784],
        ["8300", -4_588],
        ["1771", -321],
      ]);
      expect(november.every((z) => z.buchungId === buchung!.id && z.text === buchung!.description && z.belegId === null)).toBe(true);
    });
  });

  describe("Zahlungen von früher, anders gespeichert als heute gerechnet", () => {
    const speichere = (anteile: readonly { rate: number; base: number; tax: number }[]) =>
      u.sql.begin(async (tx) => {
        await tx`alter table allocations disable trigger user`;
        await tx`update allocations set tax_shares = ${JSON.stringify(anteile)}::text::jsonb`;
        await tx`alter table allocations enable trigger user`;
      });
    /** 1.154,30 € über die ganze Rechnung verteilt, auch auf die 7 %, die nach der Verrechnung nicht mehr offen sind */
    const UEBER_ALLES = [
      { rate: 1900, base: 88_997, tax: 16_910 },
      { rate: 700, base: 8_900, tax: 623 },
    ];

    it.each([
      { versteuerung: "ist", name: "zählt die Zahlung, wie sie gebucht ist", anteile: UEBER_ALLES, entgelt: 97_897, ust: 17_533 },
      { versteuerung: "soll", name: "berichtigt die Zahlung sich selbst", anteile: UEBER_ALLES, entgelt: 97_000, ust: 18_430 },
      { versteuerung: "ist", name: "zählt ein Anteil nicht, der den Betrag nicht ergibt", anteile: UEBER_ALLES.slice(0, 1), entgelt: 97_000, ust: 18_430 },
    ] as const)("$versteuerung: nach Skonto und Verrechnung $name", async ({ versteuerung, anteile, entgelt, ust }) => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung });
      await skontoVorVerrechnung();
      await speichere(anteile);
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: entgelt, vereinnahmteUst: ust });
    });

    it.each(["soll", "ist"] as const)("%s: Eine Korrektur im neuen Jahr ändert Zahlungen davor nicht", async (versteuerung) => {
      await firma(u, { kontenrahmen: "SKR04", versteuerung });
      const id = await rechnung(undefined, "2025-11-03");
      await ausbuchen("skonto", id, 2_000, "2025-11-05");
      await zahle(id, 122_350, "2025-11-06");
      await speichere([{ rate: 1900, base: 102_815, tax: 19_535 }]);
      const vorher = await einnahmen(2025);
      await verrechne(id, await korrektur(id, "2026-01-10", 5_000), 5_350, "2026-01-15");
      expect(await einnahmen(2025)).toEqual(vorher);
    });
  });

  it.each(["soll", "ist"] as const)("%s: ohne Ausbuchung bleibt die Aufteilung nach den Zahlungen", async (versteuerung) => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung });
    const id = await rechnung();
    const korrekturId = await korrektur(id);
    await zahle(id, 119_000, "2026-10-06");
    await verrechne(id, korrekturId, 10_700, "2026-11-02");
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 100_925, vereinnahmteUst: 18_075 });
  });

  it.each(["soll", "ist"] as const)("%s: ohne Korrektur trägt der Skonto beide Sätze", async (versteuerung) => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung });
    const id = await rechnung();
    await ausbuchen("skonto", id, 3_570, "2026-09-12");
    await zahle(id, 126_130, "2026-10-06");
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 106_972, vereinnahmteUst: 19_158 });
  });
});
