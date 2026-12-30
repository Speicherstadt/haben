import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { protokollEintragen } from "../../db/test-protokoll.ts";
import { leeren, ohneTrigger, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Review: „befreit“ als Kleinunternehmer bis Juni, Leistung aus Irland im Mai (§ 13b, 114 €), ab Juli Regelbesteuerung. Die Steuer
 * gehört in die Voranmeldung für das 2. Quartal (§ 18 Abs. 4a UStG) und darf in der Vorschau nur einmal stehen; der Hinweis
 * der Steuer-Rücklage darf nicht zugleich sagen, dass sie eingerechnet ist und dass sie fehlt.
 */
describe.skipIf(!testDatabaseUrl)("Review: Wechsel vom befreiten Kleinunternehmer zur Regelbesteuerung (Postgres)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("../belege/documents.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");
  let vorschau: typeof import("./vorschau.ts");
  let ruecklage: typeof import("./steuer-ruecklage.ts");
  let karte: typeof import("../../../components/SteuerRuecklageKarte.tsx");
  const actor = "test-user";
  let nummer = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../belege/documents.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
    vorschau = await import("./vorschau.ts");
    ruecklage = await import("./steuer-ruecklage.ts");
    karte = await import("../../../components/SteuerRuecklageKarte.tsx");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  }, 30_000);

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", zeitraeume: [number, number, string][]) {
    await leeren(sql)`truncate document_cancellations, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      document_amounts, documents, vat_returns, vat_frequencies, vat_extensions, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, true)`;
    for (const [year, month, frequency] of zeitraeume)
      await sql`insert into vat_frequencies (year, from_month, frequency) values (${year}, ${month}, ${frequency})`;
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
  }

  /** Leistung aus Irland zu 19 %, für die der Empfänger die Steuer schuldet (§ 13b UStG) */
  async function reverseCharge(date: string, net: number) {
    nummer++;
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, nummer]),
      filename: `beleg-${nummer}.jpg`,
    });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Cloud Hosting Ltd.",
        supplierUstId: "IE6388047V",
        invoiceNumber: `R-${nummer}`,
        documentDate: date,
        dueDate: null,
        category: "buero",
        payment: "bank",
        note: "",
        reverseCharge: "eu",
        asset: null,
        amounts: [{ taxRate: 1900, net, tax: Math.round(net * 0.19) }],
      }),
    );
    await documents.bookDocument(actor, id);
  }

  /** Kleinunternehmer bis zum Vortag, ab `tag` Regelbesteuerung */
  async function regelbesteuertAb(tag: string) {
    const eintrag = (at: string, kleinunternehmer: boolean) => ({
      at: `${at}T12:00:00Z`,
      tableName: "company",
      rowId: "1",
      action: "UPDATE",
      newValue: { kleinunternehmer },
    });
    await protokollEintragen(sql, [eintrag("2024-01-10", true), eintrag(tag, false)]);
    await sql`update company set kleinunternehmer = false`;
  }

  async function abgeben(period: { year: number; month: number }) {
    const draft = await umsatzsteuer.saveDraft(actor, period, { mode: "berechnet" });
    await sql`update vat_returns set status = 'sent', sent_at = now(), locked_at = now() where id = ${draft.id}`;
  }

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)
    it(`${kontenrahmen}, ${versteuerung}: Die Steuer des 2. Quartals steht in der Vorschau nicht zugleich in der Abschlusszahlung`, async () => {
      await firma(kontenrahmen, versteuerung, [
        [2025, 1, "keine"],
        [2025, 7, "vierteljaehrlich"],
      ]);
      // Im Mai gebucht, also noch als Kleinunternehmer ohne Vorsteuer
      await reverseCharge("2025-05-12", 60_000);
      await regelbesteuertAb("2025-07-01");
      for (const month of [43, 44]) await abgeben({ year: 2025, month });
      const { zeitraeume } = (await vorschau.liquiditaetsvorschau("2026-03-10", "6m", { ueberfaellige: true })).vorschau;
      const posten = zeitraeume.flatMap((z) => z.posten).filter((p) => p.quelle.art === "umsatzsteuer" || p.quelle.art === "nachzahlung");
      // Q2 noch anzumelden: 114 € einmal, nicht noch einmal als „Abschlusszahlung laut Jahreserklärung“
      expect(posten.map((p) => [p.text, p.richtung, p.betrag])).toEqual([[expect.stringContaining("2. Quartal 2025"), "aus", 11_400]]);
    }, 60_000);

  it("Steuer-Rücklage: Der Hinweis nennt das 2. Quartal nicht zugleich eingerechnet und fehlend", async () => {
    await firma("SKR03", "ist", [
      [2026, 1, "keine"],
      [2026, 7, "vierteljaehrlich"],
    ]);
    await reverseCharge("2026-05-12", 60_000);
    await regelbesteuertAb("2026-07-01");
    const bericht = (await ruecklage.steuerRuecklageBericht("2026-11-20"))!;
    expect(bericht.umsatzsteuer.betrag).toBe(11_400);
    const hinweise = karte.ruecklageHinweise(bericht);
    expect(hinweise.filter((h) => h.includes("eingerechnet, weil die Voranmeldung noch fehlt"))).toHaveLength(1);
    expect(hinweise.filter((h) => h.includes("Bis Juni 2026 warst du von der Voranmeldung befreit"))).toEqual([]);
  }, 60_000);
});
