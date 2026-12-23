import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { leeren, setupTestDb } from "../../test-db.ts";
import { sevdeskKonto } from "./test-sevdesk-konto.ts";

/*
 * Aufbau der Tests zum nachgetragenen Zahlungsstand (#2645): eine Firma (SKR03, Ist) und ein nachgestelltes sevDesk-Konto, je Test
 * leer. Alle Vorgänge über 119 € vom 10.11.2025, erfunden.
 */
export const actor = "test-user";
export const STICHTAG = "2025-12-31";

const ladeModule = async () => ({
  ...(await import("./umzug-abgleich.ts")),
  ...(await import("./umzug-belege.ts")),
  ...(await import("./legacy-open.ts")),
  ...(await import("./sevdesk.ts")),
  ...(await import("./sevdesk-web.ts")),
  ...(await import("@haben/import")),
});

export function zahlungsstandTest() {
  const konto = sevdeskKonto();
  // Erst nach setupTestDb geladen: Die Module lesen die Datenbank beim Import
  const haben = {} as Awaited<ReturnType<typeof ladeModule>>;
  const db: { sql?: postgres.Sql } = {};
  const sql = ((...args: Parameters<postgres.Sql>) => db.sql!(...args)) as unknown as postgres.Sql;
  const client = (signal?: AbortSignal) =>
    new haben.SevdeskClient({ apiKey: "x".repeat(32), signal, fetch: konto.fetch, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });

  beforeAll(async () => {
    db.sql = await setupTestDb();
    Object.assign(haben, await ladeModule());
  }, 60_000);

  beforeEach(async () => {
    await leeren(db.sql!)`truncate journal_lines, journal_entries, document_amounts, documents, invoice_lines, invoices, legacy_voucher_payments,
      lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, sevdesk_connection, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    konto.leeren();
    haben.setSevdeskClientFactory(({ signal }) => client(signal));
    await haben.saveSevdeskKey(actor, "0123456789abcdef0123456789abcdef");
  });

  afterAll(async () => {
    await db.sql?.end();
  });

  const abruf = async () => {
    await haben.startSevdeskImport(actor, { wait: true });
    const lauf = (await haben.latestSevdeskImport())!;
    expect(lauf).toMatchObject({ status: "fertig", error: null });
    return lauf;
  };
  const idOf = async (lexofficeId: string) => (await sql`select id from lexoffice_vouchers where lexoffice_id = ${lexofficeId}`)[0]!.id as string;
  return {
    konto,
    haben,
    sql,
    client,
    abruf,
    idOf,
    offen: async (lexofficeId: string, stichtag = STICHTAG) => {
      const id = await idOf(lexofficeId);
      return (await haben.openLegacyItems(stichtag)).find((i) => i.id === id);
    },
    detail: async (lexofficeId: string) => (await haben.legacyVoucherDetail(await idOf(lexofficeId)))!.voucher,
    nachtraege: async (lexofficeId: string) =>
      (
        await sql`select s.status, s.payment->>'status' as zahlung, (s.payment->>'openAmount')::int as offen from legacy_payment_states s
        join lexoffice_vouchers v on v.id = s.voucher_id where v.lexoffice_id = ${lexofficeId} order by s.created_at`
      ).map((r) => ({ ...r })),
    /** Prüfung im Abgleich 2025 zu übernommenen Posten; fehlt, wenn nichts zu melden ist */
    uebernommenBezahlt: async () => (await haben.reconciliation()).years.find((y) => y.year === 2025)!.checks.find((c) => /übernommener Posten/.test(c.label)),
  };
}

/** Zeilen einer CSV-Datei aus dem Jahresexport 2025 */
export async function exportDateien() {
  const { unzipSync } = await import("fflate");
  const { exportYear } = await import("./export.ts");
  const teile: Uint8Array[] = [];
  for await (const teil of exportYear(2025)) teile.push(teil);
  const zip = unzipSync(Buffer.concat(teile));
  return (datei: string) =>
    new TextDecoder()
      .decode(zip[datei]!)
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
}
