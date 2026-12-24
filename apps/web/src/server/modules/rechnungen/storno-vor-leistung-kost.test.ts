import { ACCOUNTS } from "@haben/core";
import { parseDatevBuchungsstapel } from "@haben/import";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, draftInput, firma, umgebung, umsatz, type Zeile } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Bei Bilanzierung legt das Storno vor der Leistung die Abgrenzung von Rechnung und Korrekturen zusammen. Darin stehen
 * Kostenstellen auf beiden Seiten, obwohl jede Buchung für sich in DATEV-Sätze passte (#3977).
 */

type Position = Zeile & { kost?: string };
type Dimension = "kost1" | "kost2";
type Fall = { rechnung: Position[]; korrekturen: Position[][] };

describe.skipIf(!testDatabaseUrl)("Storno vor der Leistung mit Kostenstellen (Postgres)", () => {
  const u = umgebung();

  async function kostenstelle(dimension: Dimension, code: string) {
    const [vorhanden] = await u.sql<{ id: string }[]>`select id from cost_centers where dimension = ${dimension} and code = ${code}`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    return vorhanden?.id ?? createCostCenter(actor, { dimension, code, name: code });
  }

  async function beleg(dimension: Dimension, datum: string, zeilen: Position[], correctsId?: string) {
    const input = draftInput(u, zeilen, { datum });
    const lines = [];
    for (const [i, line] of input.lines.entries()) {
      const { kost } = zeilen[i]!;
      lines.push({ ...line, ...(kost ? { [`${dimension}Id`]: await kostenstelle(dimension, kost) } : {}) });
    }
    const draft = await u.invoices.createDraft(
      actor,
      { ...input, serviceFrom: "2026-11-20", lines },
      ...(correctsId ? [{ kind: "korrektur" as const, correctsId }] : []),
    );
    return u.invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  /** Rechnung vom 01.09., Korrekturen ab dem 10.09., Leistung am 20.11. */
  async function rechnungMitKorrekturen(dimension: Dimension, rechnung: Position[], korrekturen: Position[][]) {
    const { id } = await beleg(dimension, "2026-09-01", rechnung);
    for (const [i, zeilen] of korrekturen.entries()) await beleg(dimension, `2026-09-${10 + i}`, zeilen, id);
    return id;
  }

  type Buchungszeile = { konto: string; kost: string; betrag: number };

  /** Haben-Saldo je Gruppe, ohne Gruppen auf null */
  function salden(zeilen: Buchungszeile[], gruppe: (zeile: Buchungszeile) => string) {
    const summen = new Map<string, number>();
    for (const zeile of zeilen) summen.set(gruppe(zeile), (summen.get(gruppe(zeile)) ?? 0) + zeile.betrag);
    return Object.fromEntries([...summen].filter(([, summe]) => summe !== 0).sort());
  }

  const journal = (dimension: Dimension) =>
    u.sql<Buchungszeile[]>`select account as konto, coalesce(${u.sql(dimension)}, 'ohne') as kost, (credit - debit)::int as betrag from journal_lines`;

  /** Je DATEV-Satz eine Zeile für das Konto und eine für das Gegenkonto; beide tragen seine Kennung */
  async function datevStapel(dimension: Dimension): Promise<Buchungszeile[]> {
    await u.sql`update company set datev_berater_nr = '29098', datev_mandant_nr = '55003'`;
    const { datevExport } = await import("../auswertungen/datev-export.ts");
    const { bookings } = parseDatevBuchungsstapel((await datevExport(2026)).bytes);
    return bookings.flatMap(({ account, contraAccount, side, amount, costCenter1, costCenter2 }) => {
      const kost = (dimension === "kost1" ? costCenter1 : costCenter2) || "ohne";
      const betrag = side === "S" ? amount : -amount;
      return [
        { konto: account, kost, betrag: -betrag },
        { konto: contraAccount, kost, betrag },
      ];
    });
  }

  const abgrenzungen = async () =>
    (await u.sql`select 1 from journal_entries where description like 'Erlösabgrenzung Rechnung%' and date = '2026-11-20'`).length;

  /** Nach dem Storno: im Journal je Kostenstelle nichts übrig, im Stapel ebenso */
  async function allesZurueck(dimension: Dimension, kontenrahmen: "SKR03" | "SKR04") {
    const { erloese, forderungen, erhalteneAnzahlungen } = ACCOUNTS[kontenrahmen];
    const ohneSteuer: string[] = [erloese[1900], erloese[700], forderungen, erhalteneAnzahlungen];
    const jeKost = (zeilen: Buchungszeile[]) =>
      salden(
        zeilen.filter(({ konto }) => ohneSteuer.includes(konto)),
        ({ konto, kost }) => `${konto} ${kost}`,
      );
    const jeKonto = (zeilen: Buchungszeile[]) => salden(zeilen, ({ konto }) => konto);
    const gebucht = await journal(dimension);
    expect(jeKost(gebucht)).toEqual({});
    expect(jeKonto(gebucht)).toEqual({});
    const stapel = await datevStapel(dimension);
    expect(jeKonto(stapel)).toEqual({});
    expect(jeKost(stapel.filter(({ konto }) => konto !== forderungen))).toEqual({});
    expect(new Set(stapel.map(({ kost }) => kost))).toEqual(new Set(["ohne", "PV", "LEHRE"]));
  }

  const minderung = { rechnung: [{ netto: 100_000, satz: 1900, kost: "PV" }], korrekturen: [[{ netto: -30_000, satz: 1900, kost: "LEHRE" }]] } satisfies Fall;
  const umgehaengt = {
    rechnung: [
      { netto: 400_000, satz: 1900 },
      { netto: 40_000, satz: 700, kost: "PV" },
    ],
    korrekturen: [
      [
        { netto: 90_000, satz: 1900 },
        { netto: -90_000, satz: 1900, kost: "LEHRE" },
        { netto: -1_000, satz: 700, kost: "PV" },
      ],
    ],
  } satisfies Fall;
  const mehrere = {
    rechnung: [...minderung.rechnung, { netto: 50_000, satz: 700, kost: "LEHRE" }],
    korrekturen: [...minderung.korrekturen, [{ netto: -45_000, satz: 700, kost: "PV" }]],
  } satisfies Fall;

  it.each([
    { fall: "Minderung", belege: minderung, kontenrahmen: "SKR03", versteuerung: "soll", dimension: "kost1" },
    { fall: "Minderung", belege: minderung, kontenrahmen: "SKR04", versteuerung: "soll", dimension: "kost2" },
    { fall: "Minderung", belege: minderung, kontenrahmen: "SKR03", versteuerung: "ist", dimension: "kost1" },
    { fall: "Minderung", belege: minderung, kontenrahmen: "SKR04", versteuerung: "ist", dimension: "kost1" },
    { fall: "umgehängt", belege: umgehaengt, kontenrahmen: "SKR03", versteuerung: "soll", dimension: "kost1" },
    { fall: "umgehängt", belege: umgehaengt, kontenrahmen: "SKR04", versteuerung: "ist", dimension: "kost2" },
    { fall: "zwei Korrekturen, zwei Sätze", belege: mehrere, kontenrahmen: "SKR04", versteuerung: "soll", dimension: "kost1" },
    { fall: "zwei Korrekturen, zwei Sätze", belege: mehrere, kontenrahmen: "SKR03", versteuerung: "ist", dimension: "kost1" },
  ] as const)(
    "$fall, $kontenrahmen/$versteuerung, $dimension: nimmt jede Abgrenzung einzeln zurück, auch im DATEV-Stapel",
    async ({ belege, dimension, ...art }) => {
      await firma(u, { ...art, rechtsform: "gmbh" });
      const id = await rechnungMitKorrekturen(dimension, belege.rechnung, belege.korrekturen);
      const vorher = await abgrenzungen();

      await u.invoices.cancelInvoice(actor, id, "2026-10-12");

      expect(await abgrenzungen()).toBe(2 * vorher);
      await allesZurueck(dimension, art.kontenrahmen);
    },
    60_000,
  );

  it("nach einer Teilzahlung: Erlöse und Abgrenzung am Leistungstag gehen zurück, die Zahlung bleibt offen", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist", rechtsform: "gmbh" });
    const id = await rechnungMitKorrekturen("kost1", minderung.rechnung, minderung.korrekturen);
    const transactionId = await umsatz(u, 11_900, "2026-09-20");
    await u.bank.allocate(actor, { kind: "invoice", transactionId, invoiceId: id, amount: 11_900 });

    await u.invoices.cancelInvoice(actor, id, "2026-10-12");

    const { erloese, bank } = ACCOUNTS.SKR03;
    const jeKonto = salden(await journal("kost1"), ({ konto, kost }) => `${konto} ${kost}`);
    expect(Object.keys(jeKonto).filter((konto) => konto.startsWith(erloese[1900]))).toEqual([]);
    expect(jeKonto[`${bank} ohne`]).toBe(-11_900);
    const stapel = await datevStapel("kost1");
    expect(salden(stapel, ({ konto }) => konto)).toEqual(salden(await journal("kost1"), ({ konto }) => konto));
  }, 60_000);

  it("bleibt bei einer gemeinsamen Buchung, wenn sie in DATEV-Sätze passt", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform: "gmbh" });
    const id = await rechnungMitKorrekturen("kost1", minderung.rechnung, [[{ netto: -10_000, satz: 1900, kost: "LEHRE" }]]);

    await u.invoices.cancelInvoice(actor, id, "2026-10-12");

    expect(await abgrenzungen()).toBe(3);
    const { erloese } = ACCOUNTS.SKR03;
    expect(
      salden(
        (await journal("kost1")).filter(({ konto }) => konto === erloese[1900]),
        ({ kost }) => kost,
      ),
    ).toEqual({});
  }, 60_000);

  it("eine Korrektur, die für sich nicht in DATEV-Sätze passt, lehnt Haben weiter ab", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform: "gmbh" });
    const umhaengen: Position[] = [
      { netto: 80_000, satz: 1900, kost: "LEHRE" },
      { netto: -90_000, satz: 1900, kost: "PV" },
    ];
    await expect(rechnungMitKorrekturen("kost1", minderung.rechnung, [umhaengen])).rejects.toThrow("Verschiedene KOST1-Kennungen");
    expect(await abgrenzungen()).toBe(1);
  }, 60_000);
});
