import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, ohneTrigger, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Review: Kleinunternehmer hat das 3. Quartal mit 190 € selbst geschuldeter Steuer abgegeben, danach kommt die Gutschrift über
 * denselben Betrag mit Datum im September. Die Voranmeldung ist zu berichtigen (§ 153 AO); der Monatscheck nennt sonst jede
 * Kennzahl, die „nach der Abgabe nicht mehr zu den Buchungen passt“ (docs/umsatzsteuer-abgeben.md, Vorprüfung).
 */
describe.skipIf(!testDatabaseUrl)("Review: Abgegebene Voranmeldung eines Kleinunternehmers passt nicht mehr (Postgres)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("../belege/documents.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");
  let vorpruefung: typeof import("./vorpruefung.ts");
  const actor = "test-user";
  let nummer = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../belege/documents.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
    vorpruefung = await import("./vorpruefung.ts");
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

  async function abgeben(period: { year: number; month: number }) {
    const draft = await umsatzsteuer.saveDraft(actor, period, { mode: "berechnet" });
    await sql`update vat_returns set status = 'sent', sent_at = now(), locked_at = now() where id = ${draft.id}`;
  }

  const august = async () => (await vorpruefung.monatsVorpruefung({ year: 2026, month: 8 }, "2026-11-20")).voranmeldung;

  it.each([
    ["ein Teil", -40_000],
    ["alles", -100_000],
  ])(
    "Gutschrift nach der Abgabe über %s: Der Monatscheck nennt die abgegebene Voranmeldung und was nicht mehr passt",
    async (_, net) => {
      await firma("SKR03", "ist", [[2026, 1, "vierteljaehrlich"]]);
      await reverseCharge("2026-08-20", 100_000);
      await abgeben({ year: 2026, month: 43 });
      expect(await august()).toMatchObject({ key: "2026-Q3", stand: "abgegeben", geaendert: [] });
      await reverseCharge("2026-09-28", net);
      expect(await august()).toMatchObject({ key: "2026-Q3", stand: "abgegeben", geaendert: expect.arrayContaining(["Kz 83"]) });
    },
    60_000,
  );
});
