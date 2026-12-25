import type { TaxShare } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, alteAusbuchung, firma, umgebung, umsatz } from "./test-korrektur-ausbuchung.ts";
import { neuerSatz, type Angaben } from "./test-neuer-satz.ts";

/*
 * Skonto und Forderungsausfall, die Haben bis #3862 und #3906 nach einer Korrektur falsch auf die Steuersätze verteilt hat. Sie
 * ändern sich nicht von selbst; der Abgleich nennt sie, bis sie aufgehoben und neu gebucht sind oder eine spätere Ausbuchung
 * den Fehler ausgleicht. Bei Ist meldet ihn die Zahlung danach, dann nennt er die Zahlungen des Jahres.
 *
 * Rechnung über 1.000,00 € zu 19 % und 100,00 € zu 7 % netto (1.297,00 €), davon meist 595,00 € bezahlt.
 */

const LEISTUNG = { serviceFrom: "2025-08-01", serviceTo: "2025-08-31" };
const TEILZAHLUNG = 59_500;

const ARTEN = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) =>
  (["ist", "soll"] as const).flatMap((versteuerung) =>
    [
      { leistungsdatum: "ohne Leistungsdatum", angaben: undefined },
      { leistungsdatum: "mit Leistungsdatum", angaben: LEISTUNG },
    ].map((fall) => ({ kontenrahmen, versteuerung, ...fall })),
  ),
);

/*
 * Anteile, wie sie main vor #3862 und #3906 (a51a6c118) gebucht hat. Die Korrektur nimmt 50,00 € zu 7 % zurück: 2 % Skonto samt
 * dem Unterschied der Teilzahlung zum Rest. Nimmt sie die 100,00 € ganz zurück: nur 19 %, ohne Zeile zu 7 %.
 */
const MIT_UNTERSCHIED: TaxShare[] = [
  { rate: 1900, base: 3_974, tax: 756 },
  { rate: 700, base: -2_096, tax: -147 },
];
const SKONTO = 2_487;
const NUR_19: TaxShare[] = [{ rate: 1900, base: 2_000, tax: 380 }];

/** Was der Abgleich dazu nennt: erst die Ausbuchung, bei Ist nach der Restzahlung die Zahlungen des Jahres */
const AUSBUCHUNG = [
  ["2025-10", "Ausbuchung 19", 3_974, 2_000],
  ["2025-10", "Ausbuchung 7", -2_096, 100],
];
const ZAHLUNGEN = [
  ["2025-10", "Zahlung 19", 96_026, 98_000],
  ["2025-10", "Zahlung 7", 7_096, 4_900],
];

describe.skipIf(!testDatabaseUrl)("Abgleich: Ausbuchungen von früher nach einer Korrektur (Postgres, #3906)", () => {
  const u = umgebung();
  const { beleg, rechnung, korrektur, verrechne, zahle, kennzahlen, genannt } = neuerSatz(u);

  /** Rechnung mit Teilzahlung, danach eine offene Korrektur, die `netto` zu 7 % zurücknimmt */
  async function rechnungMitTeilzahlung({ bezahlt = TEILZAHLUNG, angaben }: { bezahlt?: number; angaben?: Angaben } = {}) {
    const id = await beleg(
      [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ],
      "2025-09-01",
      undefined,
      angaben,
    );
    if (bezahlt) await zahle(id, bezahlt, "2025-09-05");
    return id;
  }
  async function mitOffenerKorrektur({ netto, ...rest }: { netto: number; bezahlt?: number; angaben?: Angaben }) {
    const id = await rechnungMitTeilzahlung(rest);
    return { id, korrekturId: await korrigiere(id, netto, rest.angaben) };
  }
  const korrigiere = (id: string, netto: number, angaben?: Angaben) => beleg([{ netto: -netto, satz: 700 }], "2025-09-10", id, angaben);

  const ausbuchen = (kind: "skonto" | "forderungsausfall", invoiceId: string, date: string, amount?: number) =>
    u.bank.writeOff(actor, { kind, invoiceId, date, amount });

  /** Hebt die `nr`-te noch geltende Ausbuchung auf */
  async function aufheben(invoiceId: string, date: string, nr = 0) {
    const rows = await u.sql<{ id: string }[]>`select id from write_offs w where invoice_id = ${invoiceId} and reverses_id is null
      and not exists (select 1 from write_offs r where r.reverses_id = w.id) order by created_at`;
    await u.bank.reverseWriteOff(actor, rows[nr]!.id, date);
  }

  /** Was der Abgleich nennt, als [Monat, Buchung und Satz, gebucht, richtig]; anderes als diese Prüfung darf es nicht sein */
  async function benannt(jahr = 2025) {
    return (await genannt(jahr)).map(({ zeitraum, posten, journal, quelle }) => {
      const treffer =
        /^Rechnung .+ \((Ausbuchung) nach der Korrektur\): Entgelt zu (\d+) %$|^Rechnung .+ \((Zahlung) nach der Ausbuchung\): Entgelt zu (\d+) %$/.exec(
          posten,
        );
      return [zeitraum, treffer ? `${treffer[1] ?? treffer[3]} ${treffer[2] ?? treffer[4]}` : posten, journal, quelle];
    });
  }

  async function hinweise(jahr = 2025): Promise<string[]> {
    const { abgleichJahr } = await import("./abgleich.ts");
    return (await abgleichJahr(jahr, "2026-12-31")).hinweise.filter((h) => h.includes("erst in einem späteren Jahr berichtigt"));
  }

  it.each(ARTEN)(
    "$kontenrahmen/$versteuerung, $leistungsdatum: Ein Skonto nach einer Teilzahlung bleibt genannt, bis es neu gebucht ist",
    async ({ kontenrahmen, versteuerung, angaben }) => {
      await firma(u, { kontenrahmen, versteuerung });
      // Ob die Korrektur beim Ausbuchen noch offen (#3906) oder schon verrechnet war (#3862), ändert nichts
      for (const zuerst of ["ausbuchen", "verrechnen"] as const) {
        const { id, korrekturId } = await mitOffenerKorrektur({ netto: 5_000, angaben });
        if (zuerst === "verrechnen") await verrechne(id, korrekturId, 5_350, "2025-10-04");
        await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
        expect(await benannt()).toEqual(AUSBUCHUNG);
        if (zuerst === "ausbuchen") await verrechne(id, korrekturId, 5_350, "2025-10-06");
        expect(await benannt()).toEqual(AUSBUCHUNG);
        const rest = 124_350 - TEILZAHLUNG - SKONTO;
        const transactionId = await zahle(id, rest, "2025-10-08");
        expect(await benannt()).toEqual(versteuerung === "ist" ? ZAHLUNGEN : AUSBUCHUNG);
        expect(await benannt(2026)).toEqual([]);

        const [zahlung] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
        await u.bank.reverseAllocation(actor, zahlung!.id, "2025-10-08");
        await aufheben(id, "2025-10-20");
        await ausbuchen("skonto", id, "2025-10-20", SKONTO);
        await u.bank.allocate(actor, { kind: "invoice", transactionId, invoiceId: id, amount: rest });
        expect(await benannt()).toEqual([]);
      }
    },
    60_000,
  );

  it.each(ARTEN)(
    "$kontenrahmen/$versteuerung, $leistungsdatum: Fehlt nur die Zeile zum zurückgenommenen Satz, zählt, ob die Umsatzsteuer falsch steht",
    async ({ kontenrahmen, versteuerung, angaben }) => {
      await firma(u, { kontenrahmen, versteuerung });
      // Bei Soll mit Leistungsdatum verteilt der Anzahlungsplan das Skonto bis zur Verrechnung über die volle Rechnung
      const falsch = versteuerung === "soll" && angaben !== undefined;
      for (const bezahlt of [0, TEILZAHLUNG]) {
        const { id, korrekturId } = await mitOffenerKorrektur({ netto: 10_000, bezahlt, angaben });
        await alteAusbuchung(id, NUR_19, { date: "2025-10-05" });
        expect(await benannt()).toEqual(
          falsch
            ? [
                ["2025-10", "Ausbuchung 19", 1_835, 2_000],
                ["2025-10", "Ausbuchung 7", 184, 0],
              ]
            : [],
        );
        await verrechne(id, korrekturId, 10_700, "2025-10-06");
        expect(await benannt()).toEqual([]);
        await zahle(id, 119_000 - 2_380 - bezahlt, "2025-10-08");
        expect(await benannt()).toEqual([]);
      }
    },
    60_000,
  );

  it.each(ARTEN)(
    "$kontenrahmen/$versteuerung, $leistungsdatum: Eine zweite Ausbuchung von früher lässt die erste nicht verschwinden",
    async ({ kontenrahmen, versteuerung, angaben }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrekturId } = await mitOffenerKorrektur({ netto: 5_000, angaben });
      await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
      await verrechne(id, korrekturId, 5_350, "2025-10-06");
      // 10,00 € verteilt wie der ganze Rest von 1.243,50 €
      const zweites = [
        { rate: 1900, base: 804, tax: 152 },
        { rate: 700, base: 41, tax: 3 },
      ] satisfies TaxShare[];
      await alteAusbuchung(id, zweites, { date: "2025-10-20" });
      await zahle(id, 124_350 - TEILZAHLUNG - SKONTO - 1_000, "2025-11-05");
      expect(await benannt()).toEqual(
        versteuerung === "ist"
          ? [
              ["2025-11", "Zahlung 19", 96_026 - 804, 98_000 - 804],
              ["2025-11", "Zahlung 7", 7_096 - 41, 4_900 - 41],
            ]
          : [
              ["2025-10", "Ausbuchung 19", 3_974 + 804, 2_000 + 804],
              ["2025-10", "Ausbuchung 7", -2_096 + 41, 100 + 41],
            ],
      );
    },
    60_000,
  );

  it("Soll: Der Forderungsausfall des Rests von früher gleicht das Skonto nicht aus", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const { id, korrekturId } = await mitOffenerKorrektur({ netto: 5_000 });
    await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
    await verrechne(id, korrekturId, 5_350, "2025-10-06");
    // 623,63 €, je Satz der Rest nach dem schon Erfassten: 1.000,00 − 458,75 − 39,74 € und 50,00 − 45,87 + 20,96 €
    const ausfall = [
      { rate: 1900, base: 50_151, tax: 9_528 },
      { rate: 700, base: 2_508, tax: 176 },
    ] satisfies TaxShare[];
    await alteAusbuchung(id, ausfall, { kind: "forderungsausfall", date: "2025-11-05" });
    // Bezahlt sind 595,00 € von 1.243,50 €, also 478,49 € zu 19 % und 23,92 € zu 7 %; den Rest dürfen die Ausbuchungen mindern
    expect(await benannt()).toEqual([
      ["2025-10", "Ausbuchung 19", 3_974 + 50_151, 100_000 - 47_849],
      ["2025-10", "Ausbuchung 7", -2_096 + 2_508, 5_000 - 2_392],
    ]);
  }, 60_000);

  it("Soll: Ein Cent Unterschied aus der alten Rundung ist kein Fehler", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const id = await beleg([{ netto: 30_887, satz: 1900 }], "2025-09-01");
    await zahle(id, 20_000, "2025-09-05");
    await beleg([{ netto: -5_000, satz: 1900 }], "2025-09-10", id);
    // Neu gebucht wären es 90,81 € und 17,25 €
    await alteAusbuchung(id, [{ rate: 1900, base: 9_080, tax: 1_726 }], { kind: "forderungsausfall", date: "2025-10-05" });
    expect(await benannt()).toEqual([]);
  }, 60_000);

  it.each(["soll", "ist"] as const)(
    "%s: Eine Korrektur, die erst nach der Ausbuchung kam, zählt für sie nicht",
    async (versteuerung) => {
      await firma(u, { kontenrahmen: "SKR04", versteuerung });
      const id = await rechnungMitTeilzahlung();
      await ausbuchen("skonto", id, "2025-09-08", 2_594);
      await korrigiere(id, 5_000);
      await ausbuchen("skonto", id, "2025-09-12", 1_000);
      expect(await benannt()).toEqual([]);
    },
    60_000,
  );

  it("Soll mit Leistungsdatum: Ist die Korrektur erstattet statt verrechnet, bleibt die alte Ausbuchung nach einem neuen Skonto genannt", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const { id, korrekturId } = await mitOffenerKorrektur({ netto: 10_000, bezahlt: 0, angaben: LEISTUNG });
    await alteAusbuchung(id, NUR_19, { date: "2025-10-05" });
    await zahle(korrekturId, -10_700, "2025-10-06");
    await ausbuchen("skonto", id, "2025-10-07", 2_380);
    expect(await benannt()).toHaveLength(2);
    await aufheben(id, "2025-10-08", 1);
    await aufheben(id, "2025-10-08");
    await ausbuchen("skonto", id, "2025-10-08", 2 * 2_380);
    expect(await benannt()).toEqual([]);
    // Ohne Verrechnung zählt die erstattete Korrektur noch zur Rechnung: 47,60 € sind 36,70 € zu 19 % und 3,67 € zu 7 %
    const { kz81, kz86 } = await kennzahlen(10, 2025);
    expect([kz81, kz86]).toEqual([-3_670, -367]);
  }, 60_000);

  it.each(ARTEN)(
    "$kontenrahmen/$versteuerung, $leistungsdatum: Richtig gebuchte Ausbuchungen nennt der Abgleich nicht",
    async ({ kontenrahmen, versteuerung, angaben }) => {
      await firma(u, { kontenrahmen, versteuerung });
      // Krumme Beträge, damit jede Rundung vorkommt
      const eine = await mitOffenerKorrektur({ netto: 5_000, bezahlt: 33_333, angaben });
      for (const [i, betrag] of [1_043, 777, 1_386].entries()) await ausbuchen("skonto", eine.id, `2025-10-0${i + 1}`, betrag);
      await verrechne(eine.id, eine.korrekturId, 2_111, "2025-10-05");
      await ausbuchen("skonto", eine.id, "2025-10-06", 997);
      await zahle(eine.id, 11_111, "2025-10-07");
      await ausbuchen("forderungsausfall", eine.id, "2025-10-08");

      const zwei = await mitOffenerKorrektur({ netto: 3_333, angaben });
      const zweite = await korrigiere(zwei.id, 6_667, angaben);
      await zahle(zweite, -1_234, "2025-10-01");
      await ausbuchen("skonto", zwei.id, "2025-10-02", 2_019);
      await zahle(zwei.id, 10_001, "2025-10-03");
      await ausbuchen("skonto", zwei.id, "2025-10-04", 503);

      // Korrektur über beide Sätze, teils verrechnet und teils erstattet: Beides ist einzeln gerundet gebucht
      for (const { erstattet, skonto } of [
        { erstattet: 374, skonto: 98_765 },
        { erstattet: 538, skonto: 98_765 },
        { erstattet: 784, skonto: 100_003 },
      ]) {
        const drei = await beleg(
          [
            { netto: 100_000, satz: 1900 },
            { netto: 10_000, satz: 700 },
          ],
          "2025-09-01",
          undefined,
          angaben,
        );
        const dritte = await beleg(
          [
            { netto: -3_333, satz: 1900 },
            { netto: -2_222, satz: 700 },
          ],
          "2025-09-10",
          drei,
          angaben,
        );
        await verrechne(drei, dritte, 1_003, "2025-10-01");
        await zahle(dritte, -erstattet, "2025-10-02");
        await ausbuchen("skonto", drei, "2025-10-03", skonto);
      }
      expect(await benannt()).toEqual([]);
    },
    60_000,
  );

  it.each(ARTEN)(
    "$kontenrahmen/$versteuerung, $leistungsdatum: Zieht der Kunde Korrektur und Skonto in einer Zahlung ab, stimmt die Verteilung",
    async ({ kontenrahmen, versteuerung, angaben }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrekturId } = await mitOffenerKorrektur({ netto: 3_333, bezahlt: 0, angaben });
      const transactionId = await umsatz(u, 122_787, "2025-10-05");
      await u.bank.allocateWithRest(actor, { transactionId, target: { kind: "invoice", invoiceId: id }, rest: "skonto", korrekturen: [korrekturId] });
      expect(await benannt()).toEqual([]);
    },
    60_000,
  );

  it.each([
    { jahr: 2025, genannteZeilen: 0, mitHinweis: 0 },
    { jahr: 2026, genannteZeilen: 2, mitHinweis: 1 },
  ])(
    "Soll: Der Forderungsausfall des Rests $jahr gleicht das Skonto von 2025 aus",
    async ({ jahr, genannteZeilen, mitHinweis }) => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
      const { id } = await mitOffenerKorrektur({ netto: 5_000 });
      await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
      expect(await hinweise()).toEqual([]);
      await ausbuchen("forderungsausfall", id, `${jahr}-11-05`);
      expect(await benannt(2025)).toHaveLength(genannteZeilen);
      expect(await hinweise(2025)).toHaveLength(mitHinweis);
      expect(await benannt(2026)).toEqual([]);
    },
    60_000,
  );

  it("Soll: 2026 aufgehoben und neu gebucht bleibt 2025 falsch und mit Hinweis genannt", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "soll" });
    const { id } = await mitOffenerKorrektur({ netto: 5_000 });
    await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
    await aufheben(id, "2026-02-01");
    await ausbuchen("skonto", id, "2026-02-01", 2_487);
    expect(await benannt(2025)).toEqual(AUSBUCHUNG);
    expect(await hinweise(2025)).toHaveLength(1);
    expect(await benannt(2026)).toEqual([]);
  }, 60_000);

  it.each(["aufgehoben", "ausgebucht"] as const)(
    "Ist: 2026 %s ist nichts mehr zu nennen, denn die Ausbuchung hat nichts gemeldet",
    async (wie) => {
      await firma(u, { kontenrahmen: "SKR04", versteuerung: "ist" });
      const { id } = await mitOffenerKorrektur({ netto: 5_000 });
      await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
      expect(await benannt(2025)).toHaveLength(2);
      if (wie === "aufgehoben") await aufheben(id, "2026-02-01");
      else await ausbuchen("forderungsausfall", id, "2026-02-01");
      expect(await benannt(2025)).toEqual([]);
      expect(await benannt(2026)).toEqual([]);
      expect(await hinweise(2025)).toEqual([]);
    },
    60_000,
  );

  it("Ist: Hat 2025 schon eine Zahlung falsch gemeldet, bleibt 2025 genannt, auch wenn das Skonto 2026 neu gebucht ist", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "ist" });
    const { id, korrekturId } = await mitOffenerKorrektur({ netto: 5_000 });
    await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
    await verrechne(id, korrekturId, 5_350, "2025-10-06");
    await zahle(id, 60_000, "2025-10-08");
    await u.sql`insert into year_closings (year) values (2025)`;
    await aufheben(id, "2026-02-01");
    const genannt2025 = await benannt(2025);
    expect(genannt2025.map(([monat, was]) => [monat, was])).toEqual([
      ["2025-10", "Zahlung 19"],
      ["2025-10", "Zahlung 7"],
    ]);
    expect(await hinweise(2025)).toEqual([]);
    await ausbuchen("skonto", id, "2026-02-01", SKONTO);
    await zahle(id, 124_350 - TEILZAHLUNG - 60_000 - SKONTO, "2026-02-02");
    // Die Zahlung 2026 gleicht aus, was die von 2025 falsch gemeldet hat; falsch bleibt nur 2025
    expect(await benannt(2025)).toEqual(genannt2025);
    expect(await hinweise(2025)).toHaveLength(1);
    expect(await benannt(2026)).toEqual([]);
  }, 60_000);

  it("Ist: Zahlt der Kunde erst 2026, steht dort die Zahlung und 2025 nichts mehr", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const { id, korrekturId } = await mitOffenerKorrektur({ netto: 5_000 });
    await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
    await verrechne(id, korrekturId, 5_350, "2025-10-06");
    expect(await benannt(2025)).toEqual(AUSBUCHUNG);
    await zahle(id, 124_350 - TEILZAHLUNG - SKONTO, "2026-01-08");
    expect(await benannt(2025)).toEqual([]);
    // Von den 980,00 € und 49,00 € stehen 458,75 € und 45,88 € schon in 2025
    expect(await benannt(2026)).toEqual([
      ["2026-01", "Zahlung 19", 96_026 - 45_875, 98_000 - 45_875],
      ["2026-01", "Zahlung 7", 7_096 - 4_588, 4_900 - 4_588],
    ]);
  }, 60_000);

  it("Ist: Fehlt nur dem Skonto der neue Satz einer verrechneten Korrektur, nennt der Abgleich das Skonto", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "ist" });
    const id = await rechnung();
    await verrechne(id, await korrektur(id));
    // 2 % von 1.297,00 €; richtig sind 20,00 € zu 19 % und 2,00 € zu 7 %
    await alteAusbuchung(id, [{ rate: 1900, base: 2_180, tax: 414 }]);
    expect(await benannt(2026)).toEqual([
      ["2026-10", "Ausbuchung 19", 2_180, 2_000],
      ["2026-10", "Ausbuchung 7", 0, 200],
    ]);
  }, 60_000);

  it("Soll: Fehlt auch der neue Satz einer verrechneten Korrektur, nennt der Abgleich die Rechnung nur einmal", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const id = await rechnung();
    await verrechne(id, await korrektur(id));
    await beleg([{ netto: -5_000, satz: 1900 }], "2026-09-20", id);
    await alteAusbuchung(id, NUR_19);
    const posten = (await genannt()).map((z) => z.posten);
    expect(posten).toHaveLength(2);
    for (const p of posten) expect(p).toContain("(Ausbuchung nach der Verrechnung)");
  }, 60_000);

  it("Soll: Ist die Ausbuchung ohne den neuen Satz wieder aufgehoben, nennt der Abgleich die falsche davor weiter", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const { id, korrekturId } = await mitOffenerKorrektur({ netto: 5_000 });
    await alteAusbuchung(id, MIT_UNTERSCHIED, { date: "2025-10-05" });
    await verrechne(id, korrekturId, 5_350, "2025-10-06");
    const aufNull = await beleg(
      [
        { netto: -10_000, satz: 1900 },
        { netto: 10_000, satz: 0 },
      ],
      "2025-10-10",
      id,
    );
    await verrechne(id, aufNull, 1_900, "2025-10-11");
    const ohneNeuenSatz = [
      { rate: 1900, base: 1_000, tax: 190 },
      { rate: 700, base: 0, tax: 0 },
    ] satisfies TaxShare[];
    await alteAusbuchung(id, ohneNeuenSatz, { date: "2025-10-12" });
    expect((await genannt(2025)).every((z) => z.posten.includes("(Ausbuchung nach der Verrechnung)"))).toBe(true);
    await aufheben(id, "2025-10-13", 1);
    expect(await benannt()).toEqual(AUSBUCHUNG);
  }, 60_000);
});
