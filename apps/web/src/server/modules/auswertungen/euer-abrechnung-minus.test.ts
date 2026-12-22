import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * EÜR, Vorsteuer-Nebenbuch und Journal einer Abrechnung mit Minus-Position und 20 % Privatanteil nach Fläche
 * (#3005). Von Hand gerechnet, alle Beträge erfunden.
 */

function dkbCsv(date: string, amount: string) {
  const kopf = ["Buchungsdatum", "Wertstellung", "Status", "Zahlungspflichtige*r", "Zahlungsempfänger*in", "Verwendungszweck", "Umsatztyp", "IBAN"];
  const rest = ["Betrag (€)", "Gläubiger-ID", "Mandatsreferenz", "Kundenreferenz"];
  const row = [date, date, "Gebucht", "Testfirma", "Lieferant", "Testzahlung", "Ausgang", "DE02100100100006820101", amount, "", "", ""];
  const csvRow = (cells: string[]) => cells.map((c) => `"${c}"`).join(";");
  return new TextEncoder().encode(`"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n${csvRow([...kopf, ...rest])}\n${csvRow(row)}\n`);
}

describe.skipIf(!testDatabaseUrl)("Auswertungen einer Abrechnung mit Minus-Position (Postgres)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("../belege/documents.ts");
  let bank: typeof import("../bank/index.ts");
  let quelle: typeof import("./euer-quelle.ts");
  let abgleich: typeof import("./abgleich.ts");
  let vorsteuer: typeof import("../umsatzsteuer/vorsteuer-belege.ts");
  let db: typeof import("../../db/index.ts").db;
  const actor = "euer-abrechnung-minus-test";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    db = (await import("../../db/index.ts")).db;
    documents = await import("../belege/documents.ts");
    bank = await import("../bank/index.ts");
    quelle = await import("./euer-quelle.ts");
    abgleich = await import("./abgleich.ts");
    vorsteuer = await import("../umsatzsteuer/vorsteuer-belege.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, write_offs, allocations,
      bank_transactions, bank_imports, bank_accounts, cash_entries, asset_depreciations, assets, journal_lines,
      journal_entries, document_splits, document_amounts, documents, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen})`;
  }

  /** Je Kostenposition der betriebliche Teil (80 %) und ihre Entnahme (20 %, Fläche 4 von 5) */
  async function abrechnung(kosten: readonly (readonly [satz: number, net: number])[], betrag: number) {
    seq++;
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, seq % 256, 77]),
      filename: `minus-privat-${seq}.jpg`,
    });
    const aufwand = kosten.reduce((s, [satz, net]) => s + net + Math.round((net * satz) / 10_000), 0);
    const positions = kosten.flatMap(([taxRate, net], i) => [
      { category: "miete", ownAccountId: null, taxRate, net: net * 0.8, tax: null, description: "", parentId: null },
      {
        category: "privatentnahme",
        ownAccountId: null,
        taxRate,
        net: net * 0.2,
        tax: null,
        description: "",
        parentId: 2 * i + 1,
        allocation: { kind: "area", business: 4, total: 5 },
      },
    ]);
    await documents.updateDocument(actor, id, {
      supplierName: "Beispiel Hausverwaltung",
      supplierUstId: "",
      invoiceNumber: `AM-${seq}`,
      documentDate: "2026-09-15",
      dueDate: null,
      payment: "bank",
      note: "",
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      positions,
      amounts: [],
      statedGross: null,
      abrechnung: { aufwand, zahlungen: [aufwand - betrag], saldo: betrag, kostensumme: aufwand, betrag },
    } as unknown as Parameters<typeof documents.updateDocument>[2]);
    return id;
  }

  const MIT_MINUS = [
    [1900, 10_000],
    [1900, -2_000],
    [700, 8_000],
  ] as const;
  const AUFGEHOBEN = [
    [1900, 10_000],
    [1900, -10_000],
    [700, 8_000],
  ] as const;

  /*
   * MIT_MINUS, Nachzahlung 100,00 €: je Satz 50,00 €; 19 %: 42,02 € + 7,98 €, 7 %: 46,73 € + 3,27 €. Privat je Satz 10,00 €,
   * davon Steuer 1,60 € und 0,65 €. Betrieblich 33,62 € + 37,38 € = 71,00 € und 6,38 € + 2,62 € = 9,00 €.
   * AUFGEHOBEN, Nachzahlung 50,00 €: alles zu 7 %: 46,73 € + 3,27 €, privat 9,35 € + 0,65 €; betrieblich 37,38 € und 2,62 €.
   */
  it.each([
    { name: "Minus im Satz", kosten: MIT_MINUS, betrag: 10_000, csv: "-100,00", miete: 7_100, steuer: 900, rahmen: "SKR03", art: "ist" },
    { name: "Minus im Satz", kosten: MIT_MINUS, betrag: 10_000, csv: "-100,00", miete: 7_100, steuer: 900, rahmen: "SKR04", art: "soll" },
    { name: "Satz hebt sich auf", kosten: AUFGEHOBEN, betrag: 5_000, csv: "-50,00", miete: 3_738, steuer: 262, rahmen: "SKR03", art: "soll" },
    { name: "Satz hebt sich auf", kosten: AUFGEHOBEN, betrag: 5_000, csv: "-50,00", miete: 3_738, steuer: 262, rahmen: "SKR04", art: "ist" },
  ] as const)(
    "$name, $rahmen/$art: EÜR, Nebenbuch und Abgleich",
    async ({ kosten, betrag, csv, miete, steuer, rahmen, art }) => {
      await reset(rahmen, art);
      const id = await abrechnung(kosten, betrag);
      await documents.bookDocument(actor, id);
      const { inputTax } = await vorsteuer.vorsteuerAusBelegen({ year: 2026, month: 9 }, db);
      const zeilen = inputTax.filter((z) => z.documentId === id);
      expect(zeilen.reduce((s, z) => s + z.tax, 0)).toBe(steuer);
      await bank.importStatement(actor, { bytes: dkbCsv("20.10.26", csv), filename: `zahlung-${seq}.csv` }, null);
      const [zahlung] = await sql<{ id: string; amount: number }[]>`select id, amount from bank_transactions order by created_at desc limit 1`;
      await bank.allocate(actor, { kind: "document", documentId: id, transactionId: zahlung!.id, amount: zahlung!.amount });
      const euer = await quelle.euerAusDemJournal(2026, db);
      const wert = (key: string) => [...euer.einnahmen, ...euer.ausgaben].find((l) => l.key === key)?.amount ?? 0;
      expect({ miete: wert("ausgabe:miete"), vorsteuer: wert("vorsteuer") }).toEqual({ miete, vorsteuer: steuer });
      expect(abgleich.abweichungen((await abgleich.euerAbgleich(2026)).zeilen)).toEqual([]);
    },
    30_000,
  );
});
