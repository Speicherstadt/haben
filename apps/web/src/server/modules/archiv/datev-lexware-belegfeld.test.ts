import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { datevLexwareGekuerztFound } from "./datev-belegnummer.ts";

/*
 * Lexware Office schreibt eine Belegnummer über 36 Zeichen gekürzt auf ihre ersten 36 ins Belegfeld 1 (DATEV-Format,
 * Feld 11, höchstens 36 Zeichen) und setzt an die Buchung des Belegs einen Beleglink `BEDI "<ID des Belegs>"`; die
 * Zahlungsbuchung hat keinen Link. Die gekürzte Nummer zählt nur ohne Link: Zwei Belege können dieselben ersten 36 Zeichen
 * haben. Nummern, Namen und IDs erfunden.
 */

const NUMMER = "Auslage 3x Werkzeugkoffer DATUM 12.03.2025, 09.15 UHR";
const BELEGFELD = NUMMER.slice(0, 36);
const ID = "3f6a2c4b-5d6e-4f80-9a10-0b7c1e52d8e1";

/** Aufwand an Kreditor mit Beleglink, Zahlung an Bank ohne; SKR03 4930, 70001, 1200 */
const aufwand = (feld: string, link = "") => `47,11;"S";"EUR";;;;4930;70001;;1203;"${feld}";;;"Werkzeugkoffer";"${link}"`;
const zahlung = (feld: string) => `47,11;"S";"EUR";;;;70001;1200;;1403;"${feld}";;;"Zahlungsausg.: Werkzeugkoffer";""`;
const bedi = (id: string) => `BEDI ""${id}""`;

const stapel = (zeilen: string[]) =>
  [
    '"EXTF";700;21;"Buchungsstapel";13;;;"";"";"";0;0;20250101;4;20250101;20251231;"";"";;;0;"EUR";;"";;;"";;;"";',
    "Umsatz;Soll-/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basisumsatz;WKZ Basisumsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext;Beleglink",
    ...zeilen,
  ].join("\r\n");

describe.skipIf(!testDatabaseUrl)("Gekürztes Belegfeld und Beleglink aus Lexware Office (Postgres)", () => {
  let abgleich: typeof import("./umzug-abgleich.ts");
  let archive: typeof import("./archive.ts");
  let belege: typeof import("./umzug-belege.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    abgleich = await import("./umzug-abgleich.ts");
    archive = await import("./archive.ts");
    belege = await import("./umzug-belege.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
    });
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'soll', 'einzelunternehmen')`;
    await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{}'::jsonb, 'lexoffice')`;
  });

  async function beleg(number: string, { id = ID, source = "lexoffice" } = {}) {
    const [{ id: importId }] = (await sql`select id from lexoffice_imports limit 1`) as unknown as [{ id: string }];
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, raw)
      values (${id}, ${source}, ${importId}, 'purchaseinvoice', 'ausgabe', ${number}, '2025-03-12', 'paid', 3959, 752, 4711, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`;
  }

  async function laden(zeilen: string[]) {
    await archive.addArchiveFile("test-user", {
      bytes: new TextEncoder().encode(stapel(zeilen)),
      filename: "EXTF_Buchungsstapel_01012025_bis_31122025.csv",
      kind: "datev",
      year: null,
    });
    const jahr = (await abgleich.reconciliation()).years.find((y) => y.year === 2025)!;
    const offen = await archive.listDatevBookings({ year: 2025, search: "", unmatched: true, page: 0 });
    return { zahlen: jahr.bookings, offen: offen.rows.map((r) => r.voucherField1) };
  }

  it("findet den Beleg zu Buchung und Zahlung, deren Belegfeld die gekürzte Nummer trägt", async () => {
    expect(BELEGFELD).toHaveLength(36);
    await beleg(NUMMER);

    const { zahlen, offen } = await laden([aufwand(BELEGFELD, bedi(ID)), zahlung(BELEGFELD)]);

    expect(zahlen).toEqual({ total: 2, unmatched: 0, withoutNumber: 0 });
    expect(offen).toEqual([]);
  });

  it("findet den Beleg über den Beleglink, auch wenn das Belegfeld nicht passt", async () => {
    await beleg(NUMMER);

    const { zahlen } = await laden([aufwand("Kassenbon", bedi(ID))]);

    expect(zahlen).toEqual({ total: 1, unmatched: 0, withoutNumber: 0 });
  });

  it("zählt eine Buchung mit Beleglink auf einen fehlenden Beleg nicht über die gekürzte Nummer eines anderen", async () => {
    const vorhanden = "Auslage 2x Werkzeugkoffer DATUM 04.10.2025, 17.45 UHR";
    const fehlend = "Auslage 2x Werkzeugkoffer DATUM 04.10.2025, 17.45 UH";
    expect(vorhanden.slice(0, 36)).toBe(fehlend.slice(0, 36));
    await beleg(vorhanden);

    const { zahlen } = await laden([aufwand(fehlend.slice(0, 36), bedi("7c1e52d8-0b7c-4e52-9a10-3f6a2c4b5d6e"))]);

    expect(zahlen).toEqual({ total: 1, unmatched: 1, withoutNumber: 0 });
  });

  it("findet den Beleg in der Belegsuche über die gekürzte Nummer", async () => {
    await beleg(NUMMER);

    expect((await belege.findLegacyVouchers(BELEGFELD)).map((v) => v.raw)).toHaveLength(1);
  });

  it("Gegenprobe: ein Beleglink auf einen Beleg, den es nicht gibt, bleibt offen", async () => {
    await beleg("RE-2025-0815");

    const { zahlen } = await laden([aufwand("RE-2025-0816", bedi("9e8d7c6b-5a49-4382-a716-1f0e2d3c4b5a"))]);

    expect(zahlen).toEqual({ total: 1, unmatched: 1, withoutNumber: 0 });
  });

  it.each([
    ["kürzer als 36 Zeichen", NUMMER.slice(0, 30)],
    ["36 Zeichen, die nicht der Anfang der Nummer sind", NUMMER.slice(1, 37)],
  ])("Gegenprobe: ein Belegfeld %s findet den Beleg nicht", async (_fall, feld) => {
    await beleg(NUMMER);

    const { zahlen } = await laden([zahlung(feld)]);

    expect(zahlen).toEqual({ total: 1, unmatched: 1, withoutNumber: 0 });
  });

  it("Gegenprobe: bei sevDesk zählen die letzten 36 Zeichen, nicht die ersten", async () => {
    await sql`update lexoffice_imports set source = 'sevdesk'`;
    await beleg(NUMMER, { source: "sevdesk" });

    const { zahlen } = await laden([zahlung(BELEGFELD)]);

    expect(zahlen).toEqual({ total: 1, unmatched: 1, withoutNumber: 0 });
  });

  it("sucht die gekürzte Nummer über einen Index statt alle Belege je Buchung zu lesen (#2050)", async () => {
    const [{ id: importId }] = (await sql`select id from lexoffice_imports limit 1`) as unknown as [{ id: string }];
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, raw)
      select 'lx-' || i, 'lexoffice', ${importId}, 'purchaseinvoice', 'ausgabe', 'Auslage Nummer ' || i || ' DATUM 12.03.2025, 09.15 UHR', '2025-03-12', 'paid', 100, 19, 119, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb
      from generate_series(1, 5000) i`;
    await sql`analyze lexoffice_vouchers`;
    const text = (query: SQL) => new PgDialect().sqlToQuery(query).sql;

    const plan = JSON.stringify(await sql.unsafe(`explain (format json) select ${text(datevLexwareGekuerztFound(`'${BELEGFELD}'`))}`));

    expect(plan).toContain("lexoffice_vouchers_number_lexware_gekuerzt");
    expect(plan).not.toContain('"Seq Scan"');
  });
});
