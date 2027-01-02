import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/* Gekaufte gewerbliche Schutzrechte als immaterielles Anlagegut (#4680), mit erfundenen Testdaten */

const actor = "schutzrecht";

describe.skipIf(!testDatabaseUrl)("Schutzrecht im Anlagenverzeichnis (Postgres, #4680)", () => {
  let sql: postgres.Sql;
  let assets: typeof import("./index.ts");
  let documents: typeof import("../belege/documents.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let figuren: typeof import("../jahreserklaerung/euer-figuren.ts");
  let ebilanz: typeof import("../jahreserklaerung/ebilanz.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let iab: typeof import("./iab.ts");
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    assets = await import("./index.ts");
    documents = await import("../belege/documents.ts");
    reports = await import("../auswertungen/reports.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    figuren = await import("../jahreserklaerung/euer-figuren.ts");
    ebilanz = await import("../jahreserklaerung/ebilanz.ts");
    stammdaten = await import("../stammdaten/index.ts");
    iab = await import("./iab.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", rechtsform = "einzelunternehmen") {
    await leeren(
      sql,
    )`truncate audit_log, audit_chain, asset_depreciations, assets, iab_zuordnungen, iab_abzuege, allocations, bank_transactions, bank_imports, bank_accounts,
      journal_lines, journal_entries, document_splits, document_amounts, documents, cost_centers, betriebe, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland, rechtsform, journal_ab)
      values (1, 'Testfirma', ${versteuerung}, ${kontenrahmen}, 'BY', ${rechtsform}, 2026)`;
  }

  const marke = { name: "Testmarke", kind: "schutzrecht" as const, method: "linear" as const, usefulLifeMonths: 120 };
  const uebernahme = {
    ...marke,
    acquisitionDate: "2025-01-10",
    cost: 600_000,
    openingDate: "2026-01-01",
    openingBookValue: 540_000,
    disposalDate: null,
    note: "",
  };

  async function gebuchterBeleg(payment: "privat" | "bank" = "privat") {
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ++seq]), filename: `marke-${seq}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Testverkäufer",
        supplierUstId: "",
        invoiceNumber: `M-${seq}`,
        documentDate: "2026-04-15",
        dueDate: null,
        category: "anlage",
        payment,
        note: "",
        amounts: [{ taxRate: 1900, net: 600_000, tax: 114_000 }],
        asset: marke,
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  const konten = async (sourceId: string) =>
    (
      await sql<{ account: string; debit: number; credit: number }[]>`select l.account, l.debit::int, l.credit::int from journal_lines l
        join journal_entries e on e.id = l.entry_id where e.source_id = ${sourceId} order by l.debit desc, l.credit desc, l.account`
    ).map((r) => ({ ...r }));

  describe.each([
    ["SKR03", "ist", { anlage: "0020", afa: "4822", abgang: "2311" }],
    ["SKR04", "soll", { anlage: "0120", afa: "6200", abgang: "6896" }],
  ] as const)("%s, %s", (kontenrahmen, versteuerung, k) => {
    it("bucht Beleg und AfA auf die immateriellen Konten und zeigt sie in EÜR, AVEÜR und Abgleich", async () => {
      await reset(kontenrahmen, versteuerung);
      const documentId = await gebuchterBeleg();
      expect((await konten(documentId)).find((l) => l.account === k.anlage)).toMatchObject({ debit: 600_000 });

      const [asset] = await assets.listAssets(2026);
      expect(asset).toMatchObject({ kind: "schutzrecht", account: k.anlage, year: { depreciation: 45_000, closing: 555_000 } });
      expect(await assets.bookDepreciation(actor, 2026, "2026-12-31")).toEqual({ booked: 1, vehicles: 0 });
      expect(await konten(asset!.id)).toEqual([
        { account: k.afa, debit: 45_000, credit: 0 },
        { account: k.anlage, debit: 0, credit: 45_000 },
      ]);

      const euer = await reports.euerForYear(2026);
      expect(euer.ausgaben.find((l) => l.key === "afaImmateriell")?.amount).toBe(45_000);
      expect(euer.ausgaben.find((l) => l.key === "afa")).toBeUndefined();
      expect(figuren.euerFigures(euer)).toMatchObject({ afaImmateriell: 45_000 });
      expect(figuren.aveuerAnlagen(await assets.listAssets(2026))).toMatchObject([{ gruppe: "immateriell", afa: 45_000, buchwertEnde: 555_000 }]);
      const { zeilen } = await abgleich.euerAbgleich(2026);
      expect(zeilen.find((z) => z.posten === "AfA auf Schutzrechte")).toMatchObject({ journal: 45_000, quelle: 45_000 });
    });

    it("bucht den Restbuchwert beim Abgang auf das Abgangskonto und setzt den Anlagenspiegel", async () => {
      // Die E-Bilanz braucht eine GmbH
      await reset(kontenrahmen, versteuerung, "gmbh");
      await gebuchterBeleg("bank");
      const [asset] = await assets.listAssets(2026);
      await assets.updateAsset(actor, asset!.id, { name: "Testmarke", disposalDate: "2026-06-30" });
      await assets.bookDepreciation(actor, 2026, "2026-12-31");
      // April bis Juni abgeschrieben, der Rest geht ab
      expect((await konten(asset!.id)).find((l) => l.account === k.abgang)).toMatchObject({ debit: 585_000 });

      const { daten } = await ebilanz.ebilanzDaten(2026, await stammdaten.loadCompany());
      expect(daten.anlagen).toMatchObject([{ position: "bs.ass.fixAss.intan.concessionBrands.tradeMarks", zugaenge: 600_000, abgaenge: 600_000 }]);
      const { ebilanzPruefen } = await import("@haben/elster");
      expect(() => ebilanzPruefen({ year: 2026, ...daten })).not.toThrow();
    });
  });

  it("lehnt andere Methoden, Entnahme und Investitionsabzugsbetrag ab", async () => {
    await reset("SKR03", "ist");
    await expect(assets.createAsset(actor, { ...uebernahme, method: "gwg", usefulLifeMonths: null })).rejects.toThrow("nur linear");
    await expect(assets.createAsset(actor, { ...uebernahme, disposalDate: "2026-06-30", disposalWithdrawal: { value: 100, inputVat: true } })).rejects.toThrow(
      "Die Entnahme eines Schutzrechts",
    );
    const asset = await assets.createAsset(actor, uebernahme);
    await expect(assets.updateAsset(actor, asset.id, { name: "Testmarke", specialDepreciation: [{ year: 2026, amount: 1_000 }] })).rejects.toThrow(
      "bewegliche Wirtschaftsgüter",
    );
  });

  it("lässt eine Anlage mit IAB-Zuordnung nicht zum Schutzrecht werden (§ 7g Abs. 1 EStG)", async () => {
    await reset("SKR03", "ist");
    const { openingDate: _tag, openingBookValue: _wert, ...neu } = { ...uebernahme, kind: "sonstiges" as const, acquisitionDate: "2026-01-10" };
    const ohneEroeffnung = neu as unknown as typeof uebernahme;
    const asset = await assets.createAsset(actor, ohneEroeffnung);
    const abzug = await iab.iabErfassen(actor, { jahr: 2025, betrag: 100_000, art: "altbestand" });
    await iab.iabZuordnen(actor, asset.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true });
    await expect(assets.updateAsset(actor, asset.id, { name: "Testmarke", kind: "schutzrecht" })).rejects.toThrow("bewegliche Wirtschaftsgüter");
  });
});
