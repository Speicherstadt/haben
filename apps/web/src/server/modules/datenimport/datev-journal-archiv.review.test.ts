import { createHash } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { ExternalImport } from "./external-schema.ts";
import { datevStapel, kleinesJahr, KONTEN, type StapelZeile } from "./datev-teststapel.ts";

const actor = "test-user";
const k = KONTEN.SKR03;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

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

  it("zwei gleichzeitige Läufe buchen einen Stapel einmal", async () => {
    await ablegen(kleinesJahr(2025));
    const { pruefwert } = (await vorschau([2025])).ergebnis!;
    const laeufe = await Promise.allSettled([1, 2, 3].map(() => journal.archivJournalBuchen(actor, [2025], { faelle: {}, pruefwert })));
    expect(laeufe.filter((l) => l.status === "fulfilled")).toHaveLength(1);
    for (const l of laeufe) if (l.status === "rejected") expect(String(l.reason)).toMatch(/seit der Vorschau geändert/);
    expect((await sql`select count(*)::int as n from journal_entries`)[0]!.n).toBe(5);
  });

  it("zwei Läufe über dieselben Quellen in anderer Reihenfolge blockieren sich nicht gegenseitig", async () => {
    const datei = (zeile: StapelZeile, jahr: number) =>
      new TextDecoder()
        .decode(datevStapel([zeile], { jahr }))
        .replace("KOST1 - Kostenstelle", "Beleginfo - Art 1")
        .replace("Buchungs GUID", "Beleginfo - Inhalt 1");
    // Die Reihenfolge der Quellen folgt aus den Prüfsummen: je Jahr eine Datei mit Buchungsnummer (BuchhaltungsButler) und eine ohne
    const paar = (jahr: number, nummerZuerst: boolean) => {
      const gebuehr = kleinesJahr(jahr)[4]!;
      const mit = datei({ ...gebuehr, kost: "Buchungsnummer", guid: "1" }, jahr);
      for (let i = 1; ; i++) {
        const ohne = datei({ ...gebuehr, text: `Gebühr ${i}` }, jahr);
        if (sha256(mit) < sha256(ohne) === nummerZuerst) return [new File([mit], `${jahr}-mit.csv`), new File([ohne], `${jahr}-ohne.csv`)];
      }
    };
    await hochladen(paar(2024, true));
    await hochladen(paar(2025, false));
    for (let runde = 0; runde < 3; runde++) {
      const laeufe = await Promise.allSettled([vorschau([2024]), vorschau([2025])]);
      expect(laeufe.map((l) => (l.status === "rejected" ? String(l.reason?.cause ?? l.reason) : "ok"))).toEqual(["ok", "ok"]);
    }
  });

  it.each([
    ["GUID im Beleglink", { beleglink: "0f0e0d0c-0b0a-4988-8776-655443322110" }, { source: "sevdesk-export" }],
    ["gleicher Nummer", { nummer: "4711" }, { gleich: true }],
  ])(
    "Verweise bleiben bei vielen Buchungen und Belegen mit %s schnell",
    async (_, zeile, art) => {
      await ablegen(Array.from({ length: 500 }, (_, i) => ({ ...kleinesJahr(2025)[1]!, text: `Einkauf ${i}`, ...zeile })));
      await buchen([2025]);
      await belege(10_000, "4711", art);
      const start = performance.now();
      expect(await verweise()).toEqual([]);
      expect(performance.now() - start).toBeLessThan(3_000);
    },
    30_000,
  );

  it("mehr als 10.000 Buchungen lehnt Haben ab, ohne sie zu laden", async () => {
    await ablegen(kleinesJahr(2025));
    await sql`insert into datev_bookings (file_id, row, date, amount, side, account, contra_account, raw)
      select f.id, 100 + i, '2025-05-05', 100, 'H', '1200', '4930', jsonb_build_object('Text', repeat(md5(i::text), 60)) from archive_files f, generate_series(1, 100000) i`;
    const vorher = process.memoryUsage().rss;
    await expect(vorschau([2025])).rejects.toThrow(/mehr als 10\.000 Buchungen/);
    expect(process.memoryUsage().rss - vorher).toBeLessThan(300_000_000);
  }, 30_000);
});
