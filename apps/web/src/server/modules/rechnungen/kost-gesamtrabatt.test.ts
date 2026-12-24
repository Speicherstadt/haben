import { ACCOUNTS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, draftInput, firma, ohneAbweichung, umgebung, type Art, type Zeile } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { tamper } from "../auswertungen/test-anhaengbar.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import type { DraftInput } from "./draft-schema.ts";

/*
 * Gesamtrabatt auf einem Beleg, dessen Positionen sich zu einem Steuersatz aufheben, etwa weil eine Korrektur eine Leistung
 * auf eine andere Kostenstelle umhängt. Jede Kostenstelle trägt ihren Betrag nach Rabatt; die Summen je Satz bleiben.
 */
describe.skipIf(!testDatabaseUrl)("Gesamtrabatt je Kostenstelle bei gegenläufigen Positionen (Postgres)", () => {
  const u = umgebung();
  const zehnProzent = { kind: "prozent", value: 1_000 } as const;
  type Position = Zeile & { kost1?: string; kost2?: string };
  type Belegart = Art & Pick<DraftInput, "discount" | "variant" | "deducts" | "advanceType">;

  async function kostenstelle(dimension: "kost1" | "kost2", code: string): Promise<string> {
    const [vorhanden] = await u.sql<{ id: string }[]>`select id from cost_centers where dimension = ${dimension} and code = ${code}`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    return vorhanden?.id ?? createCostCenter(actor, { dimension, code, name: code });
  }

  async function entwurf(zeilen: Position[], { discount = zehnProzent, variant, deducts, advanceType, ...art }: Belegart, correctsId?: string) {
    const input = draftInput(u, zeilen, art);
    // let: Kostenstellen nacheinander anlegen, eine kann in mehreren Positionen vorkommen.
    const lines: DraftInput["lines"] = [];
    for (const [i, { kost1, kost2 }] of zeilen.entries()) {
      lines.push({
        ...input.lines[i]!,
        ...(kost1 ? { kost1Id: await kostenstelle("kost1", kost1) } : {}),
        ...(kost2 ? { kost2Id: await kostenstelle("kost2", kost2) } : {}),
      });
    }
    return u.invoices.createDraft(
      actor,
      { ...input, discount, variant, deducts, advanceType, lines },
      ...(correctsId ? [{ kind: "korrektur" as const, correctsId }] : []),
    );
  }

  async function beleg(zeilen: Position[], art: Belegart = {}, correctsId?: string) {
    return u.invoices.finalizeInvoice(actor, (await entwurf(zeilen, art, correctsId)).id, kleinunternehmerStand);
  }

  /** Saldo der Erlöskonten je Satz und Kostenstelle in Cent, ohne die auf null */
  async function erloese() {
    const { erloese } = ACCOUNTS[u.kr];
    const rows = await u.sql<{ konto: string; kost: string; betrag: number }[]>`
      select l.account as konto, coalesce(l.kost1, l.kost2, 'ohne') as kost, sum(l.credit - l.debit)::int as betrag
        from journal_lines l where l.account in ${u.sql([erloese[1900], erloese[700]])}
       group by 1, 2 having sum(l.credit - l.debit) <> 0 order by 1 desc, 2`;
    return Object.fromEntries(rows.map(({ konto, kost, betrag }) => [`${konto === erloese[1900] ? 19 : 7} % ${kost}`, betrag]));
  }

  async function forderungen() {
    const [row] = await u.sql<{ betrag: number }[]>`
      select coalesce(sum(debit - credit), 0)::int as betrag from journal_lines where account = ${ACCOUNTS[u.kr].forderungen}`;
    return row!.betrag;
  }

  /** Die Buchung aus der Zeit vor der Änderung: der Rabatt fehlt auf den Zeilen, die sich zum Satz aufheben */
  async function wieFrueherGebucht(betrag: number, frueher: number) {
    await u.sql.begin((tx) =>
      tamper(tx, async () => {
        const konto = ACCOUNTS[u.kr].erloese[1900];
        const zeilen = await tx`update journal_lines set debit = case when debit > 0 then ${frueher}::bigint else 0 end,
          credit = case when credit > 0 then ${frueher}::bigint else 0 end
          where account = ${konto} and debit + credit = ${betrag} and entry_id in (
            select entry_id from journal_lines where account = ${konto} group by entry_id having sum(credit - debit) = 0) returning id`;
        expect(zeilen).toHaveLength(2);
      }),
    );
  }

  const rechnung: Position[] = [
    { netto: 100_000, satz: 1900 },
    { netto: 10_000, satz: 700, kost1: "PV" },
  ];
  /** 1.000,00 € von „ohne Kostenstelle“ nach LEHRE, 50,00 € weniger bei PV */
  const umhaengen: Position[] = [
    { netto: -100_000, satz: 1900 },
    { netto: 100_000, satz: 1900, kost1: "LEHRE" },
    { netto: -5_000, satz: 700, kost1: "PV" },
  ];

  it.each([
    { kontenrahmen: "SKR03", versteuerung: "soll" },
    { kontenrahmen: "SKR04", versteuerung: "ist" },
  ] as const)("$kontenrahmen, $versteuerung: Korrektur hängt um, Storno hebt alles auf", async (variante) => {
    await firma(u, variante);
    const original = await beleg(rechnung);
    const korrektur = await beleg(umhaengen, { datum: "2026-09-10" }, original.id);
    expect([original.gross, korrektur.gross]).toEqual([116_730, -4_815]);
    expect(await erloese()).toEqual({ "19 % LEHRE": 90_000, "7 % PV": 4_500 });
    expect(await forderungen()).toBe(111_915);
    await ohneAbweichung(u);
    await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
    expect(await erloese()).toEqual({});
    expect(await forderungen()).toBe(0);
    await ohneAbweichung(u);
  });

  it.each([
    { kontenrahmen: "SKR03", versteuerung: "ist" },
    { kontenrahmen: "SKR04", versteuerung: "soll" },
  ] as const)("$kontenrahmen, $versteuerung: Das Storno gleicht eine noch ohne Rabatt je Kostenstelle gebuchte Korrektur aus", async (variante) => {
    await firma(u, variante);
    const original = await beleg(rechnung);
    await beleg(umhaengen, { datum: "2026-09-10" }, original.id);
    await wieFrueherGebucht(90_000, 100_000);
    expect(await erloese()).toEqual({ "19 % LEHRE": 100_000, "19 % ohne": -10_000, "7 % PV": 4_500 });
    await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
    expect(await erloese()).toEqual({});
  });

  it("KOST2: Korrektur und Storno wie bei KOST1", async () => {
    const original = await beleg([
      { netto: 100_000, satz: 1900, kost2: "NORD" },
      { netto: 10_000, satz: 700 },
    ]);
    await beleg(
      [
        { netto: -100_000, satz: 1900, kost2: "NORD" },
        { netto: 100_000, satz: 1900 },
        { netto: -5_000, satz: 700 },
      ],
      { datum: "2026-09-10" },
      original.id,
    );
    expect(await erloese()).toEqual({ "19 % ohne": 90_000, "7 % ohne": 4_500 });
    await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
    expect(await erloese()).toEqual({});
  });

  it("Fester Gesamtrabatt: derselbe Anteil auf jeder Position", async () => {
    const original = await beleg(rechnung, { discount: { kind: "betrag", value: 11_000 } });
    const korrektur = await beleg(umhaengen, { datum: "2026-09-10", discount: { kind: "betrag", value: -500 } }, original.id);
    expect([original.net, korrektur.net]).toEqual([99_000, -4_500]);
    expect(await erloese()).toEqual({ "19 % LEHRE": 90_000, "7 % PV": 4_500 });
    await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
    expect(await erloese()).toEqual({});
  });

  it("Bruttopreise: Der Rabatt wirkt auf das Netto der Positionen", async () => {
    const art: Belegart = { priceMode: "brutto" };
    const original = await beleg(
      [
        { netto: 119_000, satz: 1900 },
        { netto: 10_700, satz: 700, kost1: "PV" },
      ],
      art,
    );
    await beleg(
      [
        { netto: -119_000, satz: 1900 },
        { netto: 119_000, satz: 1900, kost1: "LEHRE" },
        { netto: -5_350, satz: 700, kost1: "PV" },
      ],
      { ...art, datum: "2026-09-10" },
      original.id,
    );
    expect(await erloese()).toEqual({ "19 % LEHRE": 90_000, "7 % PV": 4_500 });
    await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
    expect(await erloese()).toEqual({});
  });

  it("Fremdwährung: Rabatt in der Belegwährung, Erlöse in Euro; Storno auch zu einer früheren Buchung", async () => {
    const art: Belegart = { currency: "CHF", exchangeRate: "0.9" };
    const original = await beleg(rechnung, art);
    await beleg(umhaengen, { ...art, datum: "2026-09-10" }, original.id);
    expect(await erloese()).toEqual({ "19 % LEHRE": 100_000, "7 % PV": 5_000 });
    await wieFrueherGebucht(100_000, 111_111);
    await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
    expect(await erloese()).toEqual({});
  });

  it("Schlussrechnung mit Abschlag: Rest je Kostenstelle nach Rabatt, Storno gleicht auch eine frühere Buchung aus", async () => {
    const abschlag = await beleg([{ netto: 50_000, satz: 700 }], { discount: null, variant: "abschlag", advanceType: "teilleistung" });
    const schluss = await beleg(
      [
        { netto: -100_000, satz: 1900 },
        { netto: 100_000, satz: 1900, kost1: "LEHRE" },
        { netto: 200_000, satz: 700, kost1: "PV" },
      ],
      { datum: "2026-09-20", variant: "schluss", deducts: [abschlag.id] },
    );
    expect(schluss.net).toBe(130_000);
    expect(await erloese()).toEqual({ "19 % LEHRE": 90_000, "19 % ohne": -90_000, "7 % PV": 130_000, "7 % ohne": 50_000 });
    await wieFrueherGebucht(90_000, 100_000);
    await u.invoices.cancelInvoice(actor, schluss.id, "2026-10-12");
    expect(await erloese()).toEqual({ "7 % ohne": 50_000 });
  });

  it.each(["einzelunternehmen", "gmbh"] as const)("Rechnungsaustausch (%s): Ersatz und dessen Storno folgen der früheren Buchung", async (rechtsform) => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform });
    const original = await beleg([
      { netto: -100_000, satz: 1900 },
      { netto: 100_000, satz: 1900, kost1: "LEHRE" },
      { netto: 10_000, satz: 700, kost1: "PV" },
    ]);
    await wieFrueherGebucht(90_000, 100_000);
    const frueher = { "19 % LEHRE": 100_000, "19 % ohne": -100_000, "7 % PV": 9_000 };
    await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
    expect(await erloese()).toEqual({});
    const ersatz = await u.invoices.copyInvoice(actor, original.id, "2026-10-13", { replacement: true });
    await u.invoices.finalizeInvoice(actor, ersatz.id, kleinunternehmerStand);
    expect(await erloese()).toEqual(frueher);
    await u.invoices.cancelInvoice(actor, ersatz.id, "2026-10-14");
    expect(await erloese()).toEqual({});
  });

  describe("GmbH mit Leistungsdatum", () => {
    it.each([
      { kontenrahmen: "SKR03", versteuerung: "soll" },
      { kontenrahmen: "SKR04", versteuerung: "ist" },
    ] as const)("$kontenrahmen, $versteuerung: Korrektur und Storno nach der Leistung", async (variante) => {
      await firma(u, { ...variante, rechtsform: "gmbh" });
      const original = await beleg(rechnung);
      expect(original.advanceAccounting).toBe("deferred");
      await beleg(umhaengen, { datum: "2026-09-10" }, original.id);
      expect(await erloese()).toEqual({ "19 % LEHRE": 90_000, "7 % PV": 4_500 });
      await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
      expect(await erloese()).toEqual({});
    });

    it("Das Storno gleicht eine früher gebuchte Korrektur aus, auch neben einer gleichen neuen", async () => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform: "gmbh" });
      const original = await beleg(rechnung);
      const hin = umhaengen.with(2, { netto: -2_000, satz: 700, kost1: "PV" });
      const zurueck: Position[] = [
        { netto: 100_000, satz: 1900 },
        { netto: -100_000, satz: 1900, kost1: "LEHRE" },
        { netto: -1_000, satz: 700, kost1: "PV" },
      ];
      await beleg(hin, { datum: "2026-09-10" }, original.id);
      await wieFrueherGebucht(90_000, 100_000);
      await beleg(zurueck, { datum: "2026-09-11" }, original.id);
      expect(await erloese()).toEqual({ "19 % LEHRE": 10_000, "19 % ohne": 80_000, "7 % PV": 6_300 });
      await beleg(hin, { datum: "2026-09-12" }, original.id);
      expect(await erloese()).toEqual({ "19 % LEHRE": 100_000, "19 % ohne": -10_000, "7 % PV": 4_500 });
      await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
      expect(await erloese()).toEqual({});
    });

    it.each([
      { erste: "mit", betrag: 100_000, pv: 5_000, discount: zehnProzent },
      { erste: "ohne", betrag: 90_000, pv: 4_500, discount: null },
    ])("Zwei Korrekturen, die erste $erste Gesamtrabatt: Die zweite gilt nicht als früher gebucht, nur weil ihr die erste gleicht", async (k) => {
      await firma(u, { kontenrahmen: "SKR04", versteuerung: "soll", rechtsform: "gmbh" });
      const original = await beleg([
        { netto: 200_000, satz: 1900 },
        { netto: 20_000, satz: 700, kost1: "PV" },
      ]);
      const korrektur = (betrag: number, pv: number): Position[] => [
        { netto: -betrag, satz: 1900 },
        { netto: betrag, satz: 1900, kost1: "LEHRE" },
        { netto: -pv, satz: 700, kost1: "PV" },
      ];
      await beleg(korrektur(k.betrag, k.pv), { datum: "2026-09-10", discount: k.discount }, original.id);
      await beleg(korrektur(90_000, 5_000), { datum: "2026-09-11" }, original.id);
      expect(await erloese()).toEqual({ "19 % LEHRE": 171_000, "19 % ohne": 9_000, "7 % PV": 9_000 });
      await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
      expect(await erloese()).toEqual({});
    });

    it("Storno vor der Leistung nimmt die vordatierten Erlöse so zurück, wie sie gebucht sind", async () => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform: "gmbh" });
      const spaeter = async (zeilen: Position[], datum: string, correctsId?: string) => {
        const { id } = await entwurf(zeilen, { datum }, correctsId);
        await u.sql`update invoices set service_from = '2026-11-20' where id = ${id}`;
        return u.invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
      };
      const original = await spaeter(rechnung, "2026-09-01");
      await spaeter(umhaengen, "2026-09-10", original.id);
      expect(await erloese()).toEqual({ "19 % LEHRE": 90_000, "7 % PV": 4_500 });
      await wieFrueherGebucht(90_000, 100_000);
      await u.invoices.cancelInvoice(actor, original.id, "2026-10-12");
      expect(await erloese()).toEqual({});
    });
  });
});
