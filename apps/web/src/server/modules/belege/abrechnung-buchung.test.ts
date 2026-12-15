import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

/*
 * Eine Abrechnung über einen Zeitraum buchen (#3005, Weg a): Gebucht wird die Differenz aus Aufwand und Zahlungen, nicht die
 * Aufstellung der Kosten — sonst zählten die Abschläge doppelt. Die Positionen bleiben am Beleg (Kostenarten, Fläche,
 * Auswertung), tragen aber keine Buchung. Geprüft wird gegen die Gegenrechnung: derselbe Betrag ohne Positionen muss
 * dieselben Zeilen ergeben. Alle Beträge sind erfunden.
 */

vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

type Felder = import("./extraction.ts").ExtractedFields;

describe.skipIf(!testDatabaseUrl)("Abrechnung buchen: die Differenz, nicht die Aufstellung (Postgres, #3005)", () => {
  let documents: typeof import("./documents.ts");
  let extraction: typeof import("./extraction.ts");
  let schema: typeof import("./extraction-schema.ts");
  let cancellation: typeof import("./cancellation.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    extraction = await import("./extraction.ts");
    schema = await import("./extraction-schema.ts");
    cancellation = await import("./cancellation.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, private_shares)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, false, '{}'::jsonb)`;
  }

  /** Lädt einen Beleg mit diesen ausgelesenen Feldern hoch; die Auslesung ist gemockt */
  async function hochladen(felder: Omit<Felder, "invoiceNumber" | "warnings">) {
    seq++;
    const fields: Felder = { ...felder, invoiceNumber: `R-${seq}`, warnings: [] };
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({
      extraction: { quelle: "test" } as unknown as import("./extraction.ts").Extraction,
      fields,
    });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 99, seq % 256, Math.floor(seq / 256)]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `beleg-${seq}.jpg` });
    return id;
  }

  /** Saldo je Konto der Buchungen des Belegs */
  async function salden(id: string) {
    const rows = await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
      from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${id}
      group by l.account order by l.account`;
    return rows.map((r) => [r.account, r.saldo]);
  }

  /** Bucht den Beleg, wie er ausgelesen wurde, und gibt die Salden zurück */
  async function buchen(id: string) {
    const geladen = (await documents.getDocument(id))!;
    expect(documents.bookingIssues(geladen.document, geladen.amounts, today(), geladen.positionen)).toEqual([]);
    await documents.bookDocument(actor, id);
    return salden(id);
  }

  /** Antwort des Modells: Kosten des Zeitraums 346,80 €, Zahlungen 380,00 €, Guthaben 33,20 € */
  const antwort: import("./extraction-schema.ts").Extraction = {
    lieferant: "Beispiel Wasserwerke",
    lieferantUstId: null,
    empfaenger: null,
    empfaengerUstId: null,
    rechnungsnummer: "WA-2026-4711",
    belegdatum: "2026-09-30",
    faelligAm: null,
    waehrung: "EUR",
    istGutschrift: false,
    betraege: [
      { steuersatz: "7", netto: "240.00", steuer: "16.80" },
      { steuersatz: "0", netto: "90.00", steuer: "0.00" },
    ],
    brutto: "33.20",
    positionen: [
      { beschreibung: "Wasser", steuersatz: "7", netto: "150.00" },
      { beschreibung: "Wasser Grundpreis", steuersatz: "7", netto: "90.00" },
      { beschreibung: "Abwasser", steuersatz: "0", netto: "90.00" },
    ],
    abrechnung: { aufwand: "346.80", zahlungen: ["380.00"], saldo: "33.20" },
    kategorie: "sonstiges",
    hinweis: null,
  };

  it("bucht die Differenz und lässt die Kostenpositionen als Aufstellung stehen", async () => {
    await firma();
    const ausgelesen = schema.toFields(antwort);
    const mit = await hochladen(ausgelesen);
    const geladen = (await documents.getDocument(mit))!;
    // Der Beleg trägt die Differenz, die Aufstellung der Kosten steht daneben
    expect(geladen.document.gross).toBe(-3_320);
    expect(geladen.document.abrechnung).toEqual({ aufwand: 34_680, zahlungen: [38_000], saldo: -3_320, kostensumme: 34_680, betrag: -3_320 });
    expect(geladen.positionen.map((p) => [p.description, p.net])).toEqual([
      ["Wasser", 15_000],
      ["Wasser Grundpreis", 9_000],
      ["Abwasser", 9_000],
    ]);
    // Gegenrechnung: derselbe Betrag ohne Positionen ergibt dieselben Zeilen
    const ohne = await hochladen({
      supplierName: ausgelesen.supplierName,
      supplierUstId: ausgelesen.supplierUstId,
      documentDate: ausgelesen.documentDate,
      dueDate: ausgelesen.dueDate,
      currency: "EUR",
      category: "sonstiges",
      amounts: ausgelesen.amounts,
    });
    expect(await buchen(mit)).toEqual(await buchen(ohne));
  }, 30_000);

  it("bucht die Differenz auch in SKR04 mit Soll-Versteuerung", async () => {
    await firma("SKR04", "soll");
    const ausgelesen = schema.toFields(antwort);
    const mit = await hochladen(ausgelesen);
    const ohne = await hochladen({
      supplierName: ausgelesen.supplierName,
      supplierUstId: ausgelesen.supplierUstId,
      documentDate: ausgelesen.documentDate,
      dueDate: ausgelesen.dueDate,
      currency: "EUR",
      category: "sonstiges",
      amounts: ausgelesen.amounts,
    });
    const saldenMit = await buchen(mit);
    // Gegenrechnung: dieselbe Differenz ohne Positionen ergibt dieselben Zeilen, jetzt auf SKR04
    expect(saldenMit).toEqual(await buchen(ohne));
    expect(saldenMit).toEqual([
      ["1401", -158],
      ["3300", 3_320],
      ["6300", -3_162],
    ]);
  }, 30_000);

  it("Storno und Neuerfassung behalten den Abrechnungsmerker und buchen die Differenz", async () => {
    await firma();
    const ausgelesen = schema.toFields(antwort);
    const id = await hochladen(ausgelesen);
    const saldenOriginal = await buchen(id);
    await cancellation.cancelDocument(actor, id, {}, "2026-10-05");
    const reentry = await cancellation.reenterDocument(actor, id);
    const kopie = (await documents.getDocument(reentry))!;
    expect(kopie.document.abrechnung).toEqual(schema.toFields(antwort).abrechnung);
    expect(kopie.document.gross).toBe(-3_320);
    // Die Neuerfassung bucht dieselbe Differenz wie der stornierte Beleg, nicht die Kostensumme
    expect(await buchen(reentry)).toEqual(saldenOriginal);
  }, 30_000);

  it("eine Abrechnung mit Privatanteil hält beim Buchen an, statt die Differenz ohne ihn zu buchen", async () => {
    await firma();
    const ausgelesen = schema.toFields(antwort);
    const id = await hochladen({
      ...ausgelesen,
      positionen: [...(ausgelesen.positionen ?? []), { description: "", taxRate: 700, net: 5_000 }],
    });
    await sql`update document_splits set category = 'privatentnahme' where document_id = ${id} and description = ''`;
    const geladen = (await documents.getDocument(id))!;
    const issues = documents.bookingIssues(geladen.document, geladen.amounts, today(), geladen.positionen);
    expect(issues.join(" ")).toMatch(/Der Privatanteil einer Abrechnung ist noch nicht umgesetzt/);
  }, 30_000);
});
