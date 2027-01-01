import { parseDatevBuchungsstapel } from "@haben/import";
import { beforeEach, describe, expect, it } from "vitest";
import { leeren, testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, grundstand, ohneAbweichung, umgebung, umsatz } from "../auswertungen/test-korrektur-ausbuchung.ts";

/*
 * KOST1 und KOST2 an Privateinlage und Privatentnahme (#4523): freiwillig, ohne Vorgabe des Kontos und ohne Sphäre, im Journal und im
 * DATEV-Stapel, aber ohne Wirkung auf Erträge und Aufwendungen je Kostenstelle. SKR03 und SKR04, Ist und Soll. Alle Daten sind erfunden.
 */

const SKR03 = { kontenrahmen: "SKR03", versteuerung: "ist" } as const;
const SKR04 = { kontenrahmen: "SKR04", versteuerung: "soll" } as const;
const KONTEN = { SKR03: { bank: "1200", entnahme: "1800", einlage: "1890" }, SKR04: { bank: "1800", entnahme: "2100", einlage: "2180" } };

describe.skipIf(!testDatabaseUrl)("Privateinlage und Privatentnahme mit Kostenstellen (Postgres, #4523)", () => {
  const u = umgebung();
  beforeEach(async () => {
    // Leert über die Vorgabe am Konto auch die Bankkonten mit
    await leeren(u.sql)`truncate bank_booking_rules, cost_centers, betriebe cascade`;
    await grundstand(u);
  });

  async function stellen() {
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const anlegen = (dimension: "kost1" | "kost2", code: string) => createCostCenter(actor, { dimension, code, name: code });
    return { k1: await anlegen("kost1", "100"), k2: await anlegen("kost2", "P1") };
  }

  type Wahl = { kost1Id?: string | null; kost2Id?: string | null; ownAccountId?: string };
  async function privat(amount: number, wahl: Wahl = {}) {
    const transactionId = await umsatz(u, amount);
    await u.bank.allocate(actor, { kind: "privat", transactionId, amount, ...wahl });
    return transactionId;
  }

  /** Zeilen der Zuordnungen als [Konto, Saldo, KOST1, KOST2] */
  const zeilen = async () =>
    (
      await u.sql<{ account: string; saldo: number; kost1: string | null; kost2: string | null }[]>`
        select l.account, (l.debit - l.credit)::int as saldo, l.kost1, l.kost2 from journal_lines l join journal_entries e on e.id = l.entry_id
         where e.source_type = 'allocation' order by l.account, l.debit - l.credit`
    ).map((z) => [z.account, z.saldo, z.kost1, z.kost2]);

  /** Kosten und Erträge je Kostenstelle, nach Buchung und wie in der EÜR */
  const bericht = async (modus: "buchung" | "euer") =>
    (await u.reports.kostenstellenBericht({ von: "2026-01-01", bis: "2026-12-31", seite: "alle", modus })).gruppen;

  it.each([SKR03, SKR04])("$kontenrahmen, $versteuerung: steht im Journal und im DATEV-Stapel, nicht im Gewinn je Kostenstelle", async (v) => {
    await firma(u, v);
    await u.sql`update company set datev_berater_nr = '29098', datev_mandant_nr = '55003'`;
    const { k1, k2 } = await stellen();
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatz(u, -10_00), amount: -10_00, kost1Id: k1 });
    const vorher = { buchung: await bericht("buchung"), euer: await bericht("euer") };
    await privat(-50_00, { kost1Id: k1, kost2Id: k2 });
    await privat(30_00, { kost2Id: k2 });
    const { bank, entnahme, einlage } = KONTEN[v.kontenrahmen];
    expect((await zeilen()).filter(([konto]) => konto === bank).map(([, , ...kost]) => kost)).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect((await zeilen()).filter(([konto]) => konto === entnahme || konto === einlage)).toEqual([
      [entnahme, 50_00, "100", "P1"],
      [einlage, -30_00, null, "P1"],
    ]);
    const { bookings } = parseDatevBuchungsstapel((await u.reports.datevExport(2026)).bytes);
    expect(bookings.map((b) => [b.amount, b.costCenter1 || null, b.costCenter2 || null])).toEqual(
      expect.arrayContaining([
        [50_00, "100", "P1"],
        [30_00, null, "P1"],
      ]),
    );
    expect(vorher.buchung).toEqual([{ kost1: "100", kost2: null, betrag: 10_00, ertrag: 0 }]);
    expect({ buchung: await bericht("buchung"), euer: await bericht("euer") }).toEqual(vorher);
    await ohneAbweichung(u);
  });

  it.each([SKR03, SKR04])("$kontenrahmen, $versteuerung: bleibt ohne Wahl leer, auch mit Vorgabe am Konto und mit Sphären", async (v) => {
    await firma(u, { ...v, rechtsform: "gmbh" });
    await u.sql`update company set sphaeren = true`;
    const { k1, k2 } = await stellen();
    await u.sql`update bank_accounts set default_kost1_id = ${k1}, default_kost2_id = ${k2}`;
    await privat(-50_00);
    await privat(20_00);
    expect((await zeilen()).map(([, , ...kost]) => kost)).toEqual(Array.from({ length: 4 }, () => [null, null]));
  });

  it("gilt je Teil einer Aufteilung und auf einem eigenen Privatkonto (#3593)", async () => {
    await firma(u, SKR03);
    const { k1, k2 } = await stellen();
    const { createOwnAccount } = await import("../eigene-konten/index.ts");
    const ownAccountId = await createOwnAccount(actor, { account: "1801", name: "Haushalt", parentCategory: "privatentnahmen" });
    await u.bank.allocateSplit(actor, {
      transactionId: await umsatz(u, -60_00),
      parts: [
        { kind: "privat", amount: -20_00, kost2Id: k2 },
        { kind: "privat", amount: -30_00, kost1Id: k1, ownAccountId },
        { kind: "privat", amount: -10_00 },
      ],
    });
    expect((await zeilen()).filter(([konto]) => konto !== "1200")).toEqual([
      ["1800", 10_00, null, null],
      ["1800", 20_00, null, "P1"],
      ["1801", 30_00, "100", null],
    ]);
  });

  it("Aufheben nimmt die Kennungen mit zurück", async () => {
    await firma(u, SKR03);
    const { k1, k2 } = await stellen();
    await privat(-50_00, { kost1Id: k1, kost2Id: k2 });
    const [zuordnung] = await u.sql<{ id: string }[]>`select id from allocations`;
    await u.bank.reverseAllocation(actor, zuordnung!.id, "2026-10-02");
    expect((await zeilen()).filter(([konto]) => konto === "1800")).toEqual([
      ["1800", -50_00, "100", "P1"],
      ["1800", 50_00, "100", "P1"],
    ]);
  });

  it("lehnt archivierte und vertauschte Kennungen ab, ebenso eine Wahl beim Geldtransit", async () => {
    await firma(u, SKR03);
    const { k1, k2 } = await stellen();
    await expect(privat(-50_00, { kost1Id: k2 })).rejects.toThrow("gehört zu KOST2");
    const transactionId = await umsatz(u, -50_00);
    for (const wahl of [{ kost1Id: k1 }, { kost2Id: k2 }])
      await expect(u.bank.allocate(actor, { kind: "geldtransit", transactionId, amount: -50_00, ...wahl })).rejects.toThrow(
        "Einnahmen, Ausgaben, Privateinlagen und Privatentnahmen",
      );
    const { setCostCenterArchived } = await import("../kostenstellen/index.ts");
    await setCostCenterArchived(actor, k1, true);
    await expect(privat(-50_00, { kost1Id: k1 })).rejects.toThrow("archiviert");
    expect(await zeilen()).toEqual([]);
  });

  it("zählt mit mehreren Betrieben zum Betrieb der KOST1", async () => {
    await firma(u, SKR03);
    const { setBetriebe, createBetrieb, createCostCenter } = await import("../kostenstellen/index.ts");
    await u.sql`update company set taetigkeit = 'Werkstatt', einkunftsart = 'gewerbe'`;
    await setBetriebe(actor, true);
    const lehre = await createBetrieb(actor, { name: "Lehre", einkunftsart: "selbstaendig" });
    const kost1Id = await createCostCenter(actor, { dimension: "kost1", code: "L1", name: "Lehre", betriebId: lehre });
    await privat(-50_00, { kost1Id });
    await privat(-20_00);
    const { privateMovementsJeBetrieb } = await import("../jahreserklaerung/entnahmen-einlagen.ts");
    const summen = await privateMovementsJeBetrieb(2026, {
      rueckfall: "erster",
      betriebJeKennung: new Map([["L1", lehre]]),
      betriebJeAnlage: new Map(),
      gewerbebetrieb: null,
      gewerbesteuerZinsen: new Set<string>(),
    });
    expect(Object.fromEntries(summen)).toEqual({ [lehre]: { entnahmen: 50_00, einlagen: 0 }, erster: { entnahmen: 20_00, einlagen: 0 } });
  });

  it("schlägt die KOST1 früherer Entnahmen nicht für andere Buchungsarten vor", async () => {
    await firma(u, { ...SKR04, rechtsform: "gmbh" });
    await u.sql`update company set sphaeren = true`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const kost1Id = await createCostCenter(actor, { dimension: "kost1", code: "V", name: "Verein", sphaere: "vermoegensverwaltung" });
    await privat(-50_00, { kost1Id });
    const letzte = await privat(-51_00, { kost1Id });
    const [{ bankAccountId }] = await u.sql<[{ bankAccountId: string }]>`select bank_account_id as "bankAccountId" from bank_transactions where id = ${letzte}`;
    const { learnedDirectSuggestions } = await import("./learned-suggestions.ts");
    const neu = { id: "neu", bankAccountId, amount: -52_00, bookingDate: "2026-10-05", counterpartyIban: null, counterpartyName: "Nordwerk Software GmbH" };
    const vorschlag = (await learnedDirectSuggestions([neu])).get("neu");
    expect(vorschlag?.kind).toBe("privat");
    // Unter keinem Feldnamen, auch wenn Vorschläge die Kostenstellen je Bankkonto lernen (#4522)
    expect(JSON.stringify(vorschlag)).not.toContain(kost1Id);
  });

  describe("als Vorschlag nach früheren Privatbuchungen mit KOST1 und KOST2 (#4522, #4497)", () => {
    /** Zwei Privatbuchungen mit Kennungen, andere als Vorgabe am Konto und ein offener Umsatz derselben Gegenpartei */
    async function gelernt(amount: number) {
      const { k1, k2 } = await stellen();
      const { createCostCenter } = await import("../kostenstellen/index.ts");
      const vorgabe = await createCostCenter(actor, { dimension: "kost1", code: "200", name: "200" });
      await u.sql`update bank_accounts set default_kost1_id = ${vorgabe}`;
      for (let i = 0; i < 2; i++) await privat(amount, { kost1Id: k1, kost2Id: k2 });
      return { offen: await umsatz(u, amount), vorgabe };
    }
    const zeile = async (id: string) =>
      (await u.bank.umsatzauswahl(await u.bank.listAccounts(), "offen", "", { feld: "datum", richtung: "ab" } as never)).find((z) => z.id === id)!;
    /** Bestätigt den Vorschlag der Liste und liest die Kennungen seiner Buchung ohne die Zeile des Geldkontos */
    async function bestaetigt(id: string) {
      const { bestaetigeVorschlaege } = await import("./bestaetigen.ts");
      await bestaetigeVorschlaege(actor, [id]);
      const gebucht = await u.sql<{ account: string; kost1: string | null; kost2: string | null }[]>`
        select l.account, l.kost1, l.kost2 from journal_lines l join journal_entries e on e.id = l.entry_id join allocations a on a.id = e.source_id
         where a.transaction_id = ${id} and l.account <> ${KONTEN[u.kr].bank}`;
      return gebucht.map((z) => ({ ...z }));
    }

    it.each([
      [SKR03, -50_00, "entnahme"],
      [SKR04, 30_00, "einlage"],
    ] as const)("%j, %i: nennt und bucht Liste wie Formular keine Kennung, auch nicht die Vorgabe des Kontos", async (v, amount, konto) => {
      await firma(u, v);
      const { offen } = await gelernt(amount);
      const { bestaetigung } = await zeile(offen);
      expect(bestaetigung).toMatchObject({ input: { kind: "privat" } });
      expect(bestaetigung).not.toHaveProperty("kosten");
      const { direct } = (await u.bank.transactionDetail(offen))!;
      expect(direct?.kind).toBe("privat");
      expect(direct?.kosten).toBeUndefined();
      expect(await bestaetigt(offen)).toEqual([{ account: KONTEN[v.kontenrahmen][konto], kost1: null, kost2: null }]);
    });

    it.each([SKR03, SKR04])("$kontenrahmen, $versteuerung: eine Buchungsregel geht vor und nimmt die Vorgabe des Kontos", async (v) => {
      await firma(u, v);
      const { offen, vorgabe } = await gelernt(-50_00);
      const regel = await u.bank.speichereBuchungsregel(actor, {
        aktiv: true,
        alleBedingungen: true,
        alleKonten: true,
        kontoIds: [],
        bedingungen: [{ feld: "gegenpartei", operator: "ist", text: "Nordwerk Software GmbH" }],
        kategorie: "software",
        steuersatz: 0,
      } as never);
      expect(await zeile(offen)).toMatchObject({
        regel: {},
        bestaetigung: { kosten: "KOST1 200 200", input: { kind: "kategorie", kategorie: { kategorie: "software" }, kost1Id: vorgabe } },
      });
      const { direct } = (await u.bank.transactionDetail(offen))!;
      expect(direct).toMatchObject({ kind: "kategorie", regel: {} });
      expect(direct?.kosten).toBeUndefined();
      // Ohne die Regel gilt wieder das Gelernte: privat und ohne Kennung
      await u.bank.setzeBuchungsregelAktiv(actor, regel, false);
      expect((await zeile(offen)).bestaetigung).toMatchObject({ input: { kind: "privat" } });
      await u.bank.setzeBuchungsregelAktiv(actor, regel, true);
      expect(await bestaetigt(offen)).toEqual([expect.objectContaining({ kost1: "200", kost2: null })]);
    });
  });
});
