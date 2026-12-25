import type { TaxShare } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, alteAusbuchung, firma, umgebung, umsatz } from "./test-korrektur-ausbuchung.ts";
import { neuerSatz, type Angaben } from "./test-neuer-satz.ts";

/*
 * Skonto und Forderungsausfall, die Haben bis #3906 bei offener Korrektur falsch auf die Steuersätze verteilt hat. Sie ändern
 * sich nicht von selbst; der Abgleich nennt sie, bis sie aufgehoben und neu gebucht sind oder eine spätere Ausbuchung den
 * Fehler ausgleicht.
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

/** Anteile, wie Haben sie bis #3906 nach der Teilzahlung gebucht hat: 2 % Skonto samt dem Unterschied der Zahlung zum Rest */
const MIT_UNTERSCHIED = {
  5000: [
    { rate: 1900, base: 3_974, tax: 756 },
    { rate: 700, base: -2_096, tax: -147 },
  ],
  10000: [
    { rate: 1900, base: 6_125, tax: 1_164 },
    { rate: 700, base: -4_587, tax: -322 },
  ],
} satisfies Record<number, TaxShare[]>;
const NUR_19: TaxShare[] = [{ rate: 1900, base: 2_000, tax: 380 }];

describe.skipIf(!testDatabaseUrl)("Abgleich: Ausbuchungen von früher bei offener Korrektur (Postgres, #3906)", () => {
  const u = umgebung();
  const { beleg, rechnung, korrektur, verrechne, zahle, genannt } = neuerSatz(u);

  /** Rechnung und offene Korrektur, die `netto` zu 7 % zurücknimmt; dazwischen die Teilzahlung */
  async function mitOffenerKorrektur({ netto, bezahlt = TEILZAHLUNG, angaben }: { netto: number; bezahlt?: number; angaben?: Angaben }) {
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
    return { id, korrekturId: await korrigiere(id, netto, angaben) };
  }
  const korrigiere = (id: string, netto: number, angaben?: Angaben) => beleg([{ netto: -netto, satz: 700 }], "2025-09-10", id, angaben);

  const ausbuchen = (kind: "skonto" | "forderungsausfall", invoiceId: string, date: string, amount?: number) =>
    u.bank.writeOff(actor, { kind, invoiceId, date, amount });

  async function aufheben(invoiceId: string, date: string) {
    const [ausbuchung] = await u.sql<
      { id: string }[]
    >`select id from write_offs where invoice_id = ${invoiceId} and reverses_id is null order by created_at limit 1`;
    await u.bank.reverseWriteOff(actor, ausbuchung!.id, date);
  }

  /** Was der Abgleich zu Ausbuchungen nennt, als [Satz, gebucht, richtig]; anderes darf er nicht nennen */
  async function benannt(jahr = 2025) {
    return (await genannt(jahr)).map(({ zeitraum, posten, journal, quelle }) => {
      const satz = /^Rechnung .+ \(Ausbuchung bei offener Korrektur\): Entgelt zu (\d+) %$/.exec(posten)?.[1];
      return [zeitraum, satz ?? posten, journal, quelle];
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
      for (const { netto, erwartet } of [
        {
          netto: 5_000,
          erwartet: [
            ["2025-10", "19", 3_974, 2_000],
            ["2025-10", "7", -2_096, 100],
          ],
        },
        {
          netto: 10_000,
          erwartet: [
            ["2025-10", "19", 6_125, 2_000],
            ["2025-10", "7", -4_587, 0],
          ],
        },
      ] as const) {
        const { id, korrekturId } = await mitOffenerKorrektur({ netto, angaben });
        const anteile = MIT_UNTERSCHIED[netto];
        const betrag = anteile.reduce((summe, a) => summe + a.base + a.tax, 0);
        await alteAusbuchung(id, anteile, { date: "2025-10-05" });
        expect(await benannt()).toEqual(erwartet);
        await verrechne(id, korrekturId, netto * 1.07, "2025-10-06");
        expect(await benannt()).toEqual(erwartet);
        const rest = 129_700 - netto * 1.07 - TEILZAHLUNG - betrag;
        const transactionId = await zahle(id, rest, "2025-10-08");
        expect(await benannt()).toEqual(erwartet);
        expect(await benannt(2026)).toEqual([]);

        const [zahlung] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
        await u.bank.reverseAllocation(actor, zahlung!.id, "2025-10-08");
        await aufheben(id, "2025-10-20");
        await ausbuchen("skonto", id, "2025-10-20", betrag);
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
      const { id, korrekturId } = await mitOffenerKorrektur({ netto: 10_000, bezahlt: 0, angaben });
      await alteAusbuchung(id, NUR_19, { date: "2025-10-05" });
      // Bei Soll mit Leistungsdatum verteilt der Anzahlungsplan das Skonto bis zur Verrechnung über die volle Rechnung
      const falsch = versteuerung === "soll" && angaben !== undefined;
      expect(await benannt()).toEqual(
        falsch
          ? [
              ["2025-10", "19", 1_835, 2_000],
              ["2025-10", "7", 184, 0],
            ]
          : [],
      );
      await verrechne(id, korrekturId, 10_700, "2025-10-06");
      expect(await benannt()).toEqual([]);
      await zahle(id, 119_000 - 2_380, "2025-10-08");
      expect(await benannt()).toEqual([]);
    },
    60_000,
  );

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
      await alteAusbuchung(id, MIT_UNTERSCHIED[5_000], { date: "2025-10-05" });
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
    await alteAusbuchung(id, MIT_UNTERSCHIED[5_000], { date: "2025-10-05" });
    await aufheben(id, "2026-02-01");
    await ausbuchen("skonto", id, "2026-02-01", 2_487);
    expect(await benannt(2025)).toEqual([
      ["2025-10", "19", 3_974, 2_000],
      ["2025-10", "7", -2_096, 100],
    ]);
    expect(await hinweise(2025)).toHaveLength(1);
    expect(await benannt(2026)).toEqual([]);
  }, 60_000);

  it.each(["aufgehoben", "ausgebucht"] as const)(
    "Ist: 2026 %s ist nichts mehr zu nennen, denn die Ausbuchung hat nichts gemeldet",
    async (wie) => {
      await firma(u, { kontenrahmen: "SKR04", versteuerung: "ist" });
      const { id } = await mitOffenerKorrektur({ netto: 5_000 });
      await alteAusbuchung(id, MIT_UNTERSCHIED[5_000], { date: "2025-10-05" });
      expect(await benannt(2025)).toHaveLength(2);
      if (wie === "aufgehoben") await aufheben(id, "2026-02-01");
      else await ausbuchen("forderungsausfall", id, "2026-02-01");
      expect(await benannt(2025)).toEqual([]);
      expect(await benannt(2026)).toEqual([]);
      expect(await hinweise(2025)).toEqual([]);
    },
    60_000,
  );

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
});
