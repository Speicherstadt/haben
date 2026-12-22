import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Belege kommen auch von außen, etwa über das Belegpostfach: E-Rechnungen mit übergroßen Feldern und viele kleine mit
 * derselben Nummer dürfen die Belegliste weder aufhalten noch aufblähen, und Werte bleiben Text. Aus der Sicherheitsprüfung.
 */
describe.skipIf(!testDatabaseUrl)("Angriff: mögliche Dublette (Postgres, #1599)", () => {
  let documents: typeof import("./documents.ts");
  let liste: typeof import("./belegliste.ts");
  let gleich: typeof import("./gleiche-nummer.ts");
  let sql: postgres.Sql;
  let fileSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    liste = await import("./belegliste.ts");
    gleich = await import("./gleiche-nummer.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate document_cancellations, journal_lines, journal_entries, document_splits, document_amounts, documents, recurring_documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
  });

  /** E-Rechnung über den echten Weg des Imports, wie ein Fremder sie ans Belegpostfach schickt */
  async function eRechnung(lieferant: string, datum: string) {
    const vorlage = readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8");
    const xml = vorlage.replace("Netzwerk Hosting GmbH", lieferant).replace("20260915", datum);
    fileSeq++;
    const bytes = new TextEncoder().encode(`${xml}<!-- ${fileSeq} -->`);
    await documents.uploadDocument("test-user", { bytes, filename: `rechnung-${fileSeq}.xml` });
    return bytes.length;
  }

  it("Belegliste: ein übergroßer Lieferantenname einer E-Rechnung vervielfacht die Antwort nicht", async () => {
    let hochgeladen = await eRechnung("A".repeat(1_000_000), "20261201");
    for (let i = 0; i < 20; i++) hochgeladen += await eRechnung(`Klein ${i}`, "20260915");
    const antwort = await liste.belegliste({}, "SKR03");
    expect(JSON.stringify(antwort).length).toBeLessThan(2 * hochgeladen);
  }, 120_000);

  it.each([
    ["demselben Namen", "'Muster'", "''"],
    ["derselben USt-IdNr. und verschiedenen Namen", "'Muster ' || g", "'DE123456789'"],
  ])(
    "Belegliste: 20.000 kleine Belege mit derselben Nummer und %s legen sie nicht lahm",
    async (_, name, ustId) => {
      await sql.unsafe(`insert into documents (sha256, filename, mime_type, size, supplier_name, supplier_ust_id, invoice_number, document_date, gross)
      select 'x-' || g, 'r.xml', 'application/xml', 1000, ${name}, ${ustId}, '1', '2026-09-15', 11900 from generate_series(1, 20000) g`);
      await sql`analyze documents`;
      const von = performance.now();
      const { documents: zeilen } = await liste.belegliste({}, "SKR03");
      expect(performance.now() - von).toBeLessThan(3_000);
      expect(zeilen.every((d) => d.dublette)).toBe(true);
    },
    300_000,
  );

  it("Nummer, Name und USt-IdNr. mit SQL- und Musterzeichen bleiben Text", async () => {
    const werte = ["' or 1=1 --", "RE-.*", "%", "_", "(a+)+$", "[[:space:]]", "$1", "\\", "'; drop table documents; --", "\u202eabc"];
    for (const [i, wert] of [...werte, ...werte].entries())
      await sql`insert into documents (sha256, filename, mime_type, size, supplier_name, supplier_ust_id, invoice_number, document_date, gross)
        values (${`w-${i}`}, 'r.xml', 'application/xml', 1, ${wert}, ${wert}, ${wert}, '2026-09-15', 11900)`;
    const rows = await sql`select * from documents`;
    const treffer = await gleich.moeglicheDubletten(rows.map((r) => r.id as string));
    for (const r of rows) {
      const zwilling = rows.filter((o) => o.id !== r.id && o.invoice_number === r.invoice_number);
      expect(treffer.get(r.id as string)).toMatchObject({ id: zwilling[0]!.id, anzahl: 1 });
      const seite = await gleich.belegeMitGleicherNummer({
        id: r.id,
        invoiceNumber: r.invoice_number,
        supplierName: r.supplier_name,
        supplierUstId: r.supplier_ust_id,
        supplierContactId: null,
        gross: 11900,
        recurringDocumentId: null,
      });
      expect(seite.map((s) => s.id)).toEqual([zwilling[0]!.id]);
    }
    expect((await sql`select count(*)::int as n from documents`)[0]!.n).toBe(20);
  }, 60_000);
});
