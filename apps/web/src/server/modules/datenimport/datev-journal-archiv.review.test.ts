import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { ExternalImport } from "./external-schema.ts";
import { datevStapel, kleinesJahr, KONTEN, type StapelZeile } from "./datev-teststapel.ts";

const actor = "test-user";
const k = KONTEN.SKR03;

/** Angriffe auf das Buchen aus dem Archiv: Inhalte von außen, gleichzeitige Läufe, große Bestände */
describe.skipIf(!testDatabaseUrl)("DATEV-Stapel aus dem Archiv: feindliche Eingaben (Postgres)", () => {
  let sql: postgres.Sql;
  let journal: typeof import("./datev-journal-archiv.ts");
  let archiv: typeof import("../archiv/index.ts");
  let buchhaltung: typeof import("../buchhaltung/journal.ts");
  let eingang: typeof import("./external-import.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    journal = await import("./datev-journal-archiv.ts");
    archiv = await import("../archiv/index.ts");
    buchhaltung = await import("../buchhaltung/journal.ts");
    eingang = await import("./external-import.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
      await tx`truncate company, year_closings, journal_entries, external_imports, invoices, documents, assets, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports cascade`;
    });
    await sql`insert into company (id, name, rechtsform, kontenrahmen, versteuerung, bundesland) values (1, 'Nordlicht', 'gmbh', 'SKR03', 'soll', 'HB')`;
  });

  const hochladen = async (dateien: File[]) => {
    const ergebnisse = await archiv.archiveUploads(actor, dateien, { kind: "datev", year: null, note: "" });
    expect(ergebnisse.map((r) => r.error).filter(Boolean)).toEqual([]);
  };
  const ablegen = (zeilen: StapelZeile[]) => hochladen([new File([datevStapel(zeilen, { jahr: 2025 }) as Uint8Array<ArrayBuffer>], "2025.csv")]);
  const vorschau = (jahre: number[]) => journal.archivJournalVorschau(actor, jahre, {});
  const buchen = async (jahre: number[]) => {
    const { ergebnis } = await vorschau(jahre);
    return journal.archivJournalBuchen(actor, jahre, { faelle: {}, pruefwert: ergebnis!.pruefwert });
  };
  const belege = async (n: number, nummer: string, { source = "lexoffice", gleich = false } = {}) => {
    const [lauf] = await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}') returning id`;
    await sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, due_date, status, contact_name, currency, net, tax, gross, taxes, categories, raw)
      select ${source}, gen_random_uuid()::text, ${lauf!.id as string}, 'purchaseinvoice', 'ausgabe', ${nummer} || case when i = 1 or ${gleich} then '' else '-' || i end, '2025-02-12', '2025-03-10', 'paid', 'Papierhaus', 'EUR',
        10000, 1900, 11900, '[]', '[]', jsonb_build_object('guid', gen_random_uuid()) from generate_series(1, ${n}) i`;
  };
  const verweise = async () => {
    const importe = await sql`select id from external_imports`;
    const verweis = await buchhaltung.herkunftVerweise(importe.map((r) => ({ sourceType: "import", sourceId: r.id as string })));
    return importe.map((r) => verweis({ sourceType: "import", sourceId: r.id as string }).voucherId).filter(Boolean);
  };
  const fremdesPaket = (evidence: Record<string, unknown>): ExternalImport => ({
    version: 2,
    source: "Fremd",
    kontenrahmen: "SKR03",
    entries: [
      {
        kind: "journal",
        externalId: "A-1",
        date: "2025-02-12",
        description: "Fremde Buchung",
        lines: [
          { account: k.buero, debit: 100, credit: 0 },
          { account: k.bank, debit: 0, credit: 100 },
        ],
        evidence,
      },
    ],
  });
  const keinOriginal = () => Promise.reject(new Error("kein Original"));

  it.each(["abc", 1.5])("ein Herkunftsnachweis mit Betrag %s legt das Journal nicht lahm", async (betrag) => {
    await belege(1, "4711");
    await eingang.runExternalImport(actor, fremdesPaket({ datev: { belegfeld1: "4711" }, archiv: { betrag } }), keinOriginal);
    await expect(verweise()).resolves.toBeInstanceOf(Array);
  });

  it("ein Belegfeld 1, das kein Text ist, sperrt das Buchen am selben Tag nicht", async () => {
    await eingang.runExternalImport(actor, fremdesPaket({ datev: { belegfeld1: 4711 } }), keinOriginal);
    await ablegen(kleinesJahr(2025));
    expect(await buchen([2025])).toMatchObject({ neu: 5 });
  });

  it.each([
    ["GUID im Beleglink", { beleglink: "0f0e0d0c-0b0a-4988-8776-655443322110" }, { source: "sevdesk-export" }],
    ["gleicher Nummer", { nummer: "4711" }, { gleich: true }],
  ])("Verweise bleiben bei vielen Buchungen und Belegen mit %s schnell", async (_, zeile, art) => {
    await ablegen(Array.from({ length: 500 }, (_, i) => ({ ...kleinesJahr(2025)[1]!, text: `Einkauf ${i}`, ...zeile })));
    await buchen([2025]);
    await belege(10_000, "4711", art);
    const start = performance.now();
    expect(await verweise()).toEqual([]);
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});
