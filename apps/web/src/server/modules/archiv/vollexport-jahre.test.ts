import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Jede Abfrage der App, solange `abfragen` eine Liste ist */
const mitschrift = vi.hoisted(() => ({ abfragen: null as string[] | null }));
vi.mock("postgres", async (importOriginal) => {
  const { default: original } = await importOriginal<typeof import("postgres")>();
  const verbinden = (url: string, optionen: postgres.Options<Record<string, postgres.PostgresType>>) =>
    original(url, { ...optionen, debug: (_, abfrage) => mitschrift.abfragen?.push(abfrage) });
  return { default: Object.assign(verbinden, original) };
});

const NOW = new Date("2026-10-02T10:00:00Z");
const ID = "00000000-0000-4000-8000-000000000001";
const ID2 = "00000000-0000-4000-8000-000000000002";

/**
 * Tabellen, die das Archiv liest, deren Zeilen aber kein eigenes Jahr ergeben, nach dem Grund. Liest das Archiv eine neue
 * Tabelle, gehört sie in jahreMitDaten (vollexport-jahre.ts) oder mit Grund hierher.
 */
const OHNE_EIGENES_JAHR = {
  "Stand beim Export, in jedem Archiv gleich": ["contacts", "contact_tags", "contact_versions", "gbr_partners", "own_accounts", "tags"],
  "nur für die Verfahrensdokumentation": [
    "archive_target",
    "backup_status",
    "bank_connections",
    "elster_certificates",
    "fints_connections",
    "inbox_settings",
    "mail_settings",
    "mcp_tokens",
    "procedure_details",
    "recurring_documents",
    "user",
    "user_logins",
    "vivid_connections",
  ],
  "gehört zu einer Buchung, einem Beleg oder einem Umsatz, dessen Jahr zählt": [
    "allocations",
    "bank_manual_entries",
    "bank_manual_entry_references",
    "document_cancellations",
    "external_imports",
    "gbr_assignments",
    "import_batches",
    "import_conflicts",
    "import_movements",
    "import_resolutions",
    "import_sources",
    "journal_lines",
    "legacy_file_states",
    "legacy_payment_states",
  ],
  "nur zum Rechnen gelesen": ["accounting_transitions", "iab_abzuege", "sevdesk_accounting_type_decisions", "sevdesk_accounting_types"],
  "steht mit demselben Zeitpunkt im Änderungsprotokoll": ["app_versions", "audit_chain"],
};

describe.skipIf(!testDatabaseUrl)("Jahre des Vollexports (Postgres)", () => {
  let sql: postgres.Sql;
  let exporter: typeof import("./export.ts");
  let auswahl: typeof import("./vollexport-jahre.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    exporter = await import("./export.ts");
    auswahl = await import("./vollexport-jahre.ts");
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, versteuerung, kontenrahmen, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', 'ist', 'SKR03', 'gbr')`;
    const tag = (jahr: number) => `${jahr}-06-15`;
    await sql.begin(async (tx) => {
      // Nur die Zeilen selbst zählen: ohne Trigger und Fremdschlüssel, und alles im Änderungsprotokoll gehört zu 2026
      await tx`set local session_replication_role = replica`;
      await tx`update audit_log set at = ${NOW.toISOString()}`;
      await tx`insert into lexoffice_vouchers (id, lexoffice_id, import_id, type, direction, date, status, net, tax, gross, taxes, categories, raw)
        values (${ID}, 'v1', ${ID}, 'invoice', 'einnahme', ${tag(2001)}, 'paid', 100, 19, 119, '[]', '[]', '{}')`;
      await tx`insert into legacy_voucher_payments (voucher_id, import_id, source, external_id, date, amount, raw) values (${ID}, ${ID}, 'sevdesk', 'z1', ${tag(2002)}, 119, '{}')`;
      await tx`insert into legacy_dunnings (external_id, import_id, number, date, status, contact_name, currency, raw)
        values ('m1', ${ID}, 'MA-1', ${tag(2003)}, 'sent', 'Kunde', 'EUR', '{}')`;
      await tx`insert into contacts (id, name) values (${ID}, 'Kunde')`;
      await tx`insert into ustid_bestaetigungen (contact_id, art, anfragende_ustid, angefragte_ustid, status, anfrage_zeitpunkt, antwort, created_by)
        values (${ID}, 'einfach', 'DE123456789', 'ATU12345678', 'evatr-0000', '2003-12-31T23:30:00Z', '{}', 'test')`;
      await tx`insert into bank_accounts (id, name, iban) values (${ID}, 'Bank', 'DE89370400440532013000')`;
      // Ein Kontoauszug ohne Umsätze über den Jahreswechsel
      await tx`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to)
        values (${ID}, 'leer.csv', 'x', 'dkb', 0, 0, '2006-12-01', '2007-01-31')`;
      await tx`insert into pauschalen (art, date, description, details, amount, journal_entry_id) values ('kilometer', ${tag(2009)}, 'Fahrt', '{}', 30, ${ID})`;
      await tx`insert into write_offs (kind, date, amount, invoice_id) values ('forderungsausfall', ${tag(2010)}, 100, ${ID})`;
      await tx`insert into document_settlements (document_id, counter_document_id, date, amount, created_by) values (${ID}, ${ID2}, ${tag(2011)}, 100, 'test')`;
      await tx`insert into invoice_settlements (invoice_id, counter_invoice_id, date, amount, created_by) values (${ID}, ${ID2}, ${tag(2012)}, 100, 'test')`;
      await tx`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months, disposal_date)
        values ('Rechner', 'sonstiges', 'linear', '0410', '2014-01-01', 90000, 36, '2016-06-30')`;
      await tx`insert into leased_vehicles (name, list_price, drive, rate, vat, lease_start, lease_end) values ('Auto', 3000000, 'verbrenner', 100, false, '2018-05-01', '2020-04-30')`;
      await tx`insert into quotes (status, number, locked_at, issue_date, valid_until, net, tax, gross) values ('final', 'AN-1', now(), ${tag(2022)}, ${tag(2022)}, 100, 19, 119)`;
    });
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  const archiv = async (jahr: number) => {
    const stuecke: Uint8Array[] = [];
    for await (const stueck of exporter.exportYear(jahr, NOW)) stuecke.push(stueck);
    return unzipSync(Buffer.concat(stuecke));
  };

  /** Alle Tabellen, die `work` liest */
  async function gelesen(work: () => Promise<unknown>): Promise<Set<string>> {
    const tabellen = new Set((await sql`select tablename from pg_tables where schemaname = 'public'`).map((t) => t.tablename as string));
    mitschrift.abfragen = [];
    try {
      await work();
      const namen = mitschrift.abfragen.flatMap((abfrage) => [...abfrage.matchAll(/\b(?:from|join)\s+"?(\w+)"?/gi)].map(([, name]) => name!));
      return new Set(namen.filter((name) => tabellen.has(name)));
    } finally {
      mitschrift.abfragen = null;
    }
  }

  it("kennt jede Tabelle, die das Jahresarchiv liest", async () => {
    const imArchiv = await gelesen(() => archiv(2026));
    const inDerAuswahl = await gelesen(() => auswahl.jahreMitDaten(NOW));
    expect(imArchiv.size).toBeGreaterThan(30);
    const offen = [...imArchiv].filter((tabelle) => !inDerAuswahl.has(tabelle)).sort();
    expect(offen).toEqual(Object.values(OHNE_EIGENES_JAHR).flat().sort());
  }, 60_000);

  it("lässt kein Jahr aus, in dessen Archiv etwas steht", async () => {
    // Was in jedem Archiv gleich ist, zeigt ein Jahr ohne Daten; Inhalt hat ein Jahr mit weiteren Dateien oder Zeilen
    const umfang = (dateien: Record<string, Uint8Array>) =>
      new Map(Object.entries(dateien).map(([pfad, bytes]) => [pfad, pfad.endsWith(".csv") ? Buffer.from(bytes).toString().split("\r\n").length : 0]));
    const leer = umfang(await archiv(1999));
    const mitInhalt: number[] = [];
    for (let jahr = 2000; jahr <= 2026; jahr++) {
      const eigenes = umfang(await archiv(jahr));
      if ([...eigenes].some(([pfad, zeilen]) => zeilen > (leer.get(pfad) ?? -1))) mitInhalt.push(jahr);
    }
    // Die Zeilen oben sind wirklich im Archiv angekommen
    expect(mitInhalt).toEqual([2001, 2002, 2003, 2004, 2006, 2007, 2009, 2010, 2011, 2012, 2014, 2015, 2016, 2018, 2019, 2020, 2022, 2026]);
    const jahre = [...new Set(await auswahl.jahreMitDaten(NOW))].sort((a, b) => a - b);
    // 2025: Das vorige Jahr ist immer dabei, wie beim Download
    expect(jahre).toEqual([...mitInhalt, 2025].sort((a, b) => a - b));
  }, 60_000);
});
