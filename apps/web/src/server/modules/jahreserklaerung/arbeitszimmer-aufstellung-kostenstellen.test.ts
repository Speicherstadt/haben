import type { Kontenrahmen } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Verteilt sich das Arbeitszimmer auf zwei Kostenstellen, stehen dafür zwei Journalzeilen. Die EÜR fasst sie vor dem Aufteilen einer
 * Zahlung nach `euerGruppierung` zusammen. Das Blatt zeigt jede für sich und muss trotzdem auf den Cent dasselbe ergeben.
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

  /** Beleg zu 19 %: Arbeitszimmer je Betrag auf einer eigenen KOST1 (A, B, …), dazu Reparatur */
  async function beleg(arbeitszimmer: readonly number[], reparatur: number, documentDate: string, kennung: number): Promise<string> {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x5c, kennung]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: "az-kost.jpg" });
    const netto = arbeitszimmer.reduce((s, n) => s + n, reparatur);
    const position = { ownAccountId: null, taxRate: 1900, description: "", parentId: null };
    const positions: object[] = [];
    for (const [i, net] of arbeitszimmer.entries())
      positions.push({ ...position, category: "arbeitszimmer", net, kost1Id: await kostenstelle(String.fromCharCode(65 + i)) });
    await documents.updateDocument(actor, id, {
      supplierName: "Malerbetrieb Muster",
      supplierUstId: "",
      invoiceNumber: "AZ-1",
      documentDate,
      dueDate: null,
      category: null,
      payment: "bank",
      paidAt: null,
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: netto, tax: Math.round((netto * 19) / 100) }],
      positions: [...positions, { ...position, category: "reparatur", net: reparatur }],
    } as unknown as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Bezahlt `zahlung` am `datum` (JJJJ-MM-TT) über das Geschäftskonto */
  async function zahle(documentId: string, zahlung: number, datum: string) {
    const betrag = (zahlung / 100).toFixed(2).replace(".", ",");
    const tag = `${datum.slice(8)}.${datum.slice(5, 7)}.${datum.slice(2, 4)}`;
    const csv = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n"${tag}";"${tag}";"Gebucht";"Testfirma";"Malerbetrieb Muster";"AZ-1";"Ausgang";"DE02100100100006820101";"-${betrag}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "auszug.csv" }, null);
    const [umsatz] = await sql<{ id: string }[]>`select id from bank_transactions where booking_date = ${datum}`;
    await bank.allocate(actor, { kind: "document", transactionId: umsatz!.id, documentId, amount: -zahlung });
  }

  /** Das Blatt eines Jahres: Summen der Spalten; der Aufwand muss der Anlage EÜR entsprechen, ohne Abgleich-Hinweis */
  async function blatt(jahr: number) {
    const b = (await aufstellung.arbeitszimmerAufstellungJahr(jahr))!;
    const zeilen = b.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen));
    const summe = (spalte: "betrieblich" | "netto" | "steuer") => zeilen.reduce((s, z) => s + z[spalte], 0);
    expect(summe("betrieblich")).toBe((await annual.euerYear(jahr)).figures.arbeitszimmer);
    expect(b.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
    return { zeilen: zeilen.length, netto: summe("netto"), steuer: summe("steuer") };
  }

  const faelle = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen, i) => [
    { kontenrahmen, positionen: [6_000, 4_000, 7_000] as const, zahlung: 5_002, kennung: 2 * i + 1 },
    { kontenrahmen, positionen: [10_000, 10_000, 10_000] as const, zahlung: 5_003, kennung: 2 * i + 2 },
  ]);
  it.each(faelle)(
    "Arbeitszimmer A und B, Reparatur $positionen, bezahlt $zahlung, $kontenrahmen",
    async ({ kontenrahmen, positionen, zahlung, kennung }) => {
      await firma(kontenrahmen);
      const [a, b, reparatur] = positionen;
      await zahle(await beleg([a, b], reparatur, "2026-02-10", kennung), zahlung, "2026-03-15");
      await blatt(2026);
    },
    30_000,
  );

  // Arbeitszimmer 147,29 € netto, darauf 27,98 € Umsatzsteuer: Beginnt das Blatt nicht dort, wo das vorige aufgehört hat,
  // sind es über die drei Jahre 27,97 €
  it.each(["SKR03", "SKR04"] as const)(
    "drei Raten in drei Jahren: Die Blätter ergeben zusammen den Beleg, auch die Umsatzsteuer, %s",
    async (kontenrahmen) => {
      await firma(kontenrahmen);
      const id = await beleg([3_943, 6_450, 4_336], 9_115, "2025-02-10", kontenrahmen === "SKR03" ? 5 : 6);
      await zahle(id, 6_794, "2025-03-15");
      await zahle(id, 6_839, "2026-03-15");
      await zahle(id, 14_741, "2027-03-15");
      const blaetter = [await blatt(2025), await blatt(2026), await blatt(2027)];
      expect(blaetter.map((b) => b.zeilen)).toEqual([3, 3, 3]);
      expect(blaetter.reduce((s, b) => s + b.netto, 0)).toBe(14_729);
      expect(blaetter.reduce((s, b) => s + b.steuer, 0)).toBe(2_798);
    },
    60_000,
  );
});
