import type { Kontenrahmen } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Verteilt sich das Arbeitszimmer auf zwei Kostenstellen, stehen dafür zwei Journalzeilen. Die EÜR fasst sie vor dem Aufteilen einer
 * Zahlung nach `euerGruppierung` zusammen, das Blatt rundet jede für sich und weicht um einen Cent ab.
 */
describe.skipIf(!testDatabaseUrl)("Jahresaufstellung Arbeitszimmer mit Kostenstellen: auf den Cent wie die EÜR (Postgres)", () => {
  let bank: typeof import("../bank/index.ts");
  let documents: typeof import("../belege/documents.ts");
  let annual: typeof import("./annual.ts");
  let aufstellung: typeof import("./arbeitszimmer-aufstellung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("../bank/index.ts");
    documents = await import("../belege/documents.ts");
    annual = await import("./annual.ts");
    aufstellung = await import("./arbeitszimmer-aufstellung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate document_settlements, document_cancellations, write_offs, vat_returns, allocations, cash_entries, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, document_splits, document_amounts, documents, recurring_documents, pauschalen, year_closings, company cascade`;
  });

  async function firma(kontenrahmen: Kontenrahmen) {
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, kleinunternehmer, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'ist', ${kontenrahmen}, false, 'einzelunternehmen')`;
  }

  /** Kennungen lassen sich nicht löschen, die zweite Verwendung nimmt deshalb die vorhandene */
  async function kostenstelle(code: string): Promise<string> {
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const [vorhanden] = await sql<{ id: string }[]>`select id from cost_centers where dimension = 'kost1' and code = ${code}`;
    return vorhanden?.id ?? createCostCenter(actor, { dimension: "kost1", code, name: code });
  }

  /** Beleg zu 19 %: Arbeitszimmer auf KOST1 A und B, dazu Reparatur; davon `zahlung` bezahlt */
  async function belegMitTeilzahlung([a, b, reparatur]: readonly [number, number, number], zahlung: number, kennung: number) {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x5c, kennung]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: "az-kost.jpg" });
    const netto = a + b + reparatur;
    const position = { ownAccountId: null, taxRate: 1900, description: "", parentId: null };
    await documents.updateDocument(actor, id, {
      supplierName: "Malerbetrieb Muster",
      supplierUstId: "",
      invoiceNumber: "AZ-1",
      documentDate: "2026-02-10",
      dueDate: null,
      category: null,
      payment: "bank",
      paidAt: null,
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: netto, tax: (netto * 19) / 100 }],
      positions: [
        { ...position, category: "arbeitszimmer", net: a, kost1Id: await kostenstelle("A") },
        { ...position, category: "arbeitszimmer", net: b, kost1Id: await kostenstelle("B") },
        { ...position, category: "reparatur", net: reparatur },
      ],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    const betrag = (zahlung / 100).toFixed(2).replace(".", ",");
    const csv = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n"15.03.26";"15.03.26";"Gebucht";"Testfirma";"Malerbetrieb Muster";"AZ-1";"Ausgang";"DE02100100100006820101";"-${betrag}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "auszug.csv" }, null);
    const [umsatz] = await sql<{ id: string }[]>`select id from bank_transactions`;
    await bank.allocate(actor, { kind: "document", transactionId: umsatz!.id, documentId: id, amount: -zahlung });
  }

  const faelle = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen, i) => [
    { kontenrahmen, positionen: [6_000, 4_000, 7_000] as const, zahlung: 5_002, kennung: 2 * i + 1 },
    { kontenrahmen, positionen: [10_000, 10_000, 10_000] as const, zahlung: 5_003, kennung: 2 * i + 2 },
  ]);
  it.each(faelle)(
    "Arbeitszimmer A und B, Reparatur $positionen, bezahlt $zahlung, $kontenrahmen",
    async ({ kontenrahmen, positionen, zahlung, kennung }) => {
      await firma(kontenrahmen);
      await belegMitTeilzahlung(positionen, zahlung, kennung);
      const blatt = (await aufstellung.arbeitszimmerAufstellungJahr(2026))!;
      const summe = blatt.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen)).reduce((s, z) => s + z.betrieblich, 0);
      expect(summe).toBe((await annual.euerYear(2026)).figures.arbeitszimmer);
      expect(blatt.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
    },
    30_000,
  );
});
