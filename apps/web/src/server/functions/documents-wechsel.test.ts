import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mitKontierung } from "../modules/belege/test-kontierung.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";

vi.mock("@tanstack/react-start", async (orig) => {
  const chain = {
    middleware: () => chain,
    validator: () => chain,
    inputValidator: () => chain,
    server: () => chain,
    client: () => chain,
    handler: (h: unknown) => h,
  };
  return { ...(await orig<object>()), createServerFn: () => chain };
});

describe.skipIf(!testDatabaseUrl)("Belegseite nach einem Wechsel zur Regelbesteuerung (Postgres)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 60_000);
  afterAll(async () => void (await sql?.end()));

  // Die Bestätigung nach § 24 UStG braucht nur, wer Vorsteuer abzieht (#696); es zählt der Tag der Leistung (UStAE 15.1 Abs. 5)
  it("7,8 % aus der Zeit als Kleinunternehmer: „Vor dem Buchen“ verlangt keine Bestätigung", async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, document_splits, document_amounts, documents, company, audit_log, audit_chain,
      kleinunternehmer_changes cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', 'ist', 'SKR03', true)`;
    await sql`update company set kleinunternehmer = false, regelbesteuerung_ab = '2026-01-01'`;
    const documents = await import("../modules/belege/documents.ts");
    const { id } = await documents.uploadDocument("seite", {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 7, 8]),
      filename: "hof.jpg",
    });
    await documents.updateDocument(
      "seite",
      id,
      mitKontierung({
        ...{ supplierName: "Hofladen Kramer", supplierUstId: "", invoiceNumber: "H-1", documentDate: "2025-12-10", dueDate: null, note: "" },
        ...{ category: "wareneinkauf", payment: "bank", reverseCharge: null, amounts: [{ taxRate: 780, net: 10_000, tax: 780 }] },
      }),
    );
    const { getDocumentDetail } = await import("./documents.ts");
    const seite = getDocumentDetail as unknown as (a: { data: string; context: unknown }) => Promise<{ issues: unknown[] }>;
    expect((await seite({ data: id, context: { user: { id: "u", role: "inhaber", name: "V" } } })).issues).toEqual([]);
  }, 60_000);
});
