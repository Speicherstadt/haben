import { zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Eingangsbelege nach § 13b UStG aus Lexware Office (#2706). Dort trägt man den Nettobetrag ein und wählt eine
 * § 13b-Kategorie; die Steuer rechnet Lexware dazu (https://help.lexware.de/de-form/articles/548215). In der Sicherung sieht
 * die Position aus wie jede andere mit 19 %. Der ganze Weg: ZIP der Web-Oberfläche → Archiv → Abgleich. Beträge erfunden.
 */

interface Position {
  category: string;
  amount: number;
  /** Satz, mit dem Lexware rechnet; fehlt = 19 % */
  calcPercent?: number;
}

interface Beleg {
  id: number;
  date: string;
  positions: Position[];
  taxType?: "gross" | "net";
  /** Zahlbetrag laut Lexware; bei § 13b ohne Steuer */
  total: number;
  creditNote?: boolean;
  open?: boolean;
}

const encode = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));
const uuid = (id: number) => `40000000-0000-4000-8000-${String(id).padStart(12, "0")}`;

/** Ein Beleg der Sicherung, Felder wie packages/import/test-fixtures/lexoffice-web/purchase-gross.json */
function eintrag(b: Beleg) {
  const type = b.creditNote ? "PurchaseCreditNote" : "PurchaseInvoice";
  const status = b.open ? "open" : "paidoff";
  const file = `dateien/${uuid(b.id)}/1-beleg.pdf`;
  return {
    list: {
      entityId: uuid(b.id),
      entityType: "bookkeepingvoucher",
      entitySubType: type,
      identificationNumber: `B-${b.id}`,
      openAmount: b.open ? -b.total : 0,
      totalGrossAmount: b.total,
      billingStatus: status,
      voucherDate: `${b.date}T00:00:00.000+01:00`,
      contactId: null,
      contactName: "Muster Cloud Ltd.",
    },
    details: {
      identificationNumber: `B-${b.id}`,
      voucherType: type,
      billingStatus: status,
      contactName: "Muster Cloud Ltd.",
      voucherDate: `${b.date}T00:00:00.000+01:00`,
      totalGrossAmount: b.total,
      paymentListItems: b.open ? [{ paymentItemType: "openExpense", amount: b.total }] : [{ paymentItemType: "balanced", amount: 0 }],
      bookkeepingVoucherItems: b.positions.map((p) => ({
        taxRate: { percent: 19, calcPercent: p.calcPercent ?? 19 },
        amount: p.amount,
        postingCategory: { postingCategoryId: `cat-${p.category}`, name: p.category, type: "outgo" },
        correctedPostingCategory: null,
      })),
    },
    capsa: { voucherType: type, identificationNumber: `B-${b.id}`, voucherDate: b.date, taxType: b.taxType ?? "gross", totalGrossAmount: b.total },
    files: [{ path: file, filename: "beleg.pdf", mimeType: "application/pdf", role: "anhang" }],
  };
}

function sicherung(belege: Beleg[]) {
  const files = Object.fromEntries(
    belege.flatMap((b) => [
      [`belege/${uuid(b.id)}.json`, encode(eintrag(b))],
      [`dateien/${uuid(b.id)}/1-beleg.pdf`, encode(`%PDF-1.4\n% Beleg ${b.id}\n%%EOF\n`)],
    ]),
  );
  const manifest = encode({ format: "haben-lexware-web", version: 1, part: 1, createdAt: "2026-11-02T10:00:00.000Z" });
  return [{ name: "teil-01.zip", bytes: zipSync({ "manifest.json": manifest, "kontakte.json": encode([]), ...files }) }];
}

describe.skipIf(!testDatabaseUrl)("§ 13b-Eingangsbelege aus Lexware Office (Postgres)", () => {
  let lexoffice: typeof import("./lexoffice.ts") &
    typeof import("./umzug-abgleich.ts") &
    typeof import("./umzug-umsatzsteuer.ts") &
    typeof import("./umzug-belege.ts");
  let legacyOpen: typeof import("./legacy-open.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    lexoffice = {
      ...(await import("./lexoffice.ts")),
      ...(await import("./umzug-abgleich.ts")),
      ...(await import("./umzug-umsatzsteuer.ts")),
      ...(await import("./umzug-belege.ts")),
    };
    legacyOpen = await import("./legacy-open.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function umzug(belege: Beleg[], kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await leeren(sql)`truncate journal_lines, journal_entries, document_amounts, documents, legacy_file_states, lexoffice_voucher_files, lexoffice_vouchers,
      lexoffice_imports, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${versteuerung}, 'einzelunternehmen')`;
    await lexoffice.startWebImport("test-user", sicherung(belege), { wait: true });
    expect((await lexoffice.latestImport())?.progress).toMatchObject({ imported: belege.length, failed: [] });
  }

  const jahr = async () => (await lexoffice.reconciliation()).years.find((y) => y.year === 2026)!;
  const kategorieCheck = (checks: { label: string }[]) => checks.find((c) => c.label.includes("§ 13b"));

  describe.each(["SKR03", "SKR04"] as const)("%s", (kontenrahmen) => {
    it.each(["ist", "soll"] as const)("EU: Betrag in Kz 46, Steuer in Kz 47 und 67, nichts in Kz 66 (%s)", async (versteuerung) => {
      await umzug([{ id: 1, date: "2026-02-10", total: 150, positions: [{ category: "Fremdleistungen §13b", amount: 150 }] }], kontenrahmen, versteuerung);
      const year = await jahr();
      expect(year.vat).toHaveLength(1);
      expect(year.vat[0]).toMatchObject({ month: "2026-02", kz46: 15_000, kz47: 2_850, kz67: 2_850, kz84: 0, kz85: 0, kz66: 0, otherPurchases: 0 });
      // Die Steuer schuldest du selbst: Der Lieferant hat den Nettobetrag berechnet, mehr ist nicht zu zahlen
      expect(year.ausgaben).toEqual({ count: 1, net: 15_000, tax: 0, gross: 15_000 });
      expect(kategorieCheck(year.checks)).toBeUndefined();
    });

    it("Drittland und Bauleistungen: Betrag in Kz 84, Steuer in Kz 85 und 67", async () => {
      await umzug(
        [
          { id: 1, date: "2026-02-10", total: 80, positions: [{ category: "Lizenzen und Konzessionen §13b Drittland", amount: 80 }] },
          { id: 2, date: "2026-02-20", total: 1_000, positions: [{ category: "Bauleistungen §13b", amount: 1_000 }] },
        ],
        kontenrahmen,
      );
      const year = await jahr();
      expect(year.vat[0]).toMatchObject({ kz84: 108_000, kz85: 20_520, kz67: 20_520, kz46: 0, kz47: 0, kz66: 0, otherPurchases: 0 });
      expect(year.ausgaben).toEqual({ count: 2, net: 108_000, tax: 0, gross: 108_000 });
    });
  });

  it("Beleg mit normaler und § 13b-Position: nur die normale zählt in Kz 66", async () => {
    await umzug([
      {
        id: 1,
        date: "2026-03-05",
        total: 319,
        positions: [
          { category: "Bürobedarf", amount: 119 },
          { category: "Beratung §13b", amount: 200 },
        ],
      },
    ]);
    const year = await jahr();
    expect(year.vat[0]).toMatchObject({ kz66: 1_900, kz46: 20_000, kz47: 3_800, kz67: 3_800 });
    expect(year.ausgaben).toEqual({ count: 1, net: 30_000, tax: 1_900, gross: 31_900 });

    // Belegliste, Belegansicht und die Belege zum Monat (MCP) zeigen dieselben Beträge
    const [row] = await lexoffice.listLegacyVouchers({ year: 2026, direction: "alle", search: "", ohneDatei: false });
    expect(row).toMatchObject({ net: 30_000, tax: 1_900, gross: 31_900 });
    const detail = (await lexoffice.legacyVoucherDetail(row!.id))!.voucher;
    expect(detail).toMatchObject({ net: 30_000, tax: 1_900, gross: 31_900 });
    expect(detail.taxes).toEqual([
      { rate: 1900, net: 10_000, tax: 1_900 },
      { rate: 0, net: 20_000, tax: 0 },
    ]);
    expect(detail.categories.map((c) => [c.name, c.rate, c.net, c.tax])).toEqual([
      ["Bürobedarf", 1900, 10_000, 1_900],
      ["Beratung §13b", 1900, 20_000, 0],
    ]);
    const { vouchers } = await lexoffice.legacyVouchersForPeriod({ period: "2026-03", direction: "alle", search: "", withPayments: true, limit: 50 });
    expect(vouchers.map((v) => [v.net, v.tax, v.gross])).toEqual([[30_000, 1_900, 31_900]]);
  });

  it("Gutschrift des Lieferanten mindert dieselben Kennzahlen", async () => {
    await umzug([
      { id: 1, date: "2026-04-02", total: 150, positions: [{ category: "Werbung §13b", amount: 150 }] },
      { id: 2, date: "2026-04-20", total: 50, creditNote: true, positions: [{ category: "Werbung §13b", amount: 50 }] },
    ]);
    const year = await jahr();
    expect(year.vat[0]).toMatchObject({ kz46: 10_000, kz47: 1_900, kz67: 1_900, kz66: 0 });
    expect(year.ausgaben).toEqual({ count: 2, net: 10_000, tax: 0, gross: 10_000 });
  });

  it("netto erfasster Beleg: der Betrag ist auch dort die Bemessungsgrundlage", async () => {
    await umzug([
      {
        id: 1,
        date: "2026-05-05",
        taxType: "net",
        total: 179,
        positions: [
          { category: "Bürobedarf", amount: 100 },
          { category: "Werbung §13b Drittland", amount: 60 },
        ],
      },
    ]);
    const year = await jahr();
    expect(year.vat[0]).toMatchObject({ kz66: 1_900, kz84: 6_000, kz85: 1_140, kz67: 1_140 });
    expect(year.ausgaben).toEqual({ count: 1, net: 16_000, tax: 1_900, gross: 17_900 });
  });

  it("Datenbank und Nachrechnung erkennen dieselben Schreibweisen", async () => {
    const names = ["Beratung § 13b", "Beratung §\u00a013b", "Beratung §\u202f13b", "BERATUNG §13B"];
    await umzug(names.map((category, i) => ({ id: i + 1, date: "2026-05-20", total: 10, positions: [{ category, amount: 10 }] })));
    const year = await jahr();
    expect(year.vat[0]).toMatchObject({ kz46: 4_000, kz66: 0, otherPurchases: 0 });
    expect(year.ausgaben).toMatchObject({ net: 4_000, tax: 0 });
  });

  it("Position mit Satz 0: die Steuer nach dem Regelsatz des Belegdatums", async () => {
    await umzug([{ id: 1, date: "2026-06-05", total: 40, positions: [{ category: "Fortbildung §13b", amount: 40, calcPercent: 0 }] }]);
    expect((await jahr()).vat[0]).toMatchObject({ kz46: 4_000, kz47: 760, kz67: 760, kz66: 0 });
  });

  it("unbekannte § 13b-Kategorie: nicht in Kz 66, sondern unter „Andere Bezüge“, und das Jahr ist nicht vollständig", async () => {
    await umzug([{ id: 1, date: "2026-07-05", total: 70, positions: [{ category: "Schrottlieferungen § 13b", amount: 70 }] }]);
    const year = await jahr();
    expect(year.vat[0]).toMatchObject({ otherPurchases: 7_000, kz66: 0, kz46: 0, kz84: 0, kz67: 0 });
    expect(kategorieCheck(year.checks)).toMatchObject({ ok: false, detail: expect.stringContaining("Schrottlieferungen § 13b") });
    expect(year.ready).toBe(false);
  });

  it("normale Eingangsbelege bleiben, wie sie sind, die Archivkopie auch bei § 13b", async () => {
    await umzug([
      { id: 1, date: "2026-08-05", total: 238, positions: [{ category: "Fremdleistungen", amount: 238 }] },
      { id: 2, date: "2026-08-06", total: 150, positions: [{ category: "Fremdleistungen §13b", amount: 150 }] },
    ]);
    expect((await jahr()).vat[0]).toMatchObject({ kz66: 3_800, kz46: 15_000 });
    // Gespeichert ist weiter, was die Sicherung nennt; eingeordnet wird beim Lesen, auch bei schon importierten Belegen
    const stored = await sql`select net, tax, gross from lexoffice_vouchers order by number`;
    expect(stored.map((v) => [v.net, v.tax, v.gross])).toEqual([
      [20_000, 3_800, 23_800],
      [12_605, 2_395, 15_000],
    ]);
  });

  it("offener Posten: der übernommene Beleg trägt den vollen Betrag und keine Vorsteuer", async () => {
    await umzug([{ id: 1, date: "2026-02-10", total: 150, open: true, positions: [{ category: "Fremdleistungen §13b", amount: 150 }] }]);
    const [item] = await legacyOpen.openLegacyItems("2026-06-30");
    expect(item).toMatchObject({ number: "B-1", open: 15_000, blocker: null });
    const { id } = await legacyOpen.takeOverLegacyItem("test-user", item!.id, "2026-06-30");
    const [document] = await sql`select net, tax, gross from documents where id = ${id}`;
    expect([document!.net, document!.tax, document!.gross]).toEqual([15_000, 0, 15_000]);
    const amounts = await sql`select tax_rate, net, tax from document_amounts where document_id = ${id}`;
    expect(amounts.map((a) => [a.tax_rate, a.net, a.tax])).toEqual([[0, 15_000, 0]]);
  });
});
