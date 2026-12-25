import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Verrechnung mit einer Aufladung (#1908), wenn sich danach etwas ändert: Aufheben und Belegstorno im Folgejahr, umgebuchte
 * Zahlung, spätere Leistung. Maßstab ist das Geld: Es fließt mit der Aufladung ab, die Ausgaben eines Jahres sind genau
 * seine Zahlungen (§ 11 Abs. 2 Satz 1 EStG).
 */
describe.skipIf(!testDatabaseUrl)("Verrechnete Aufladung: Storno, Umbuchen und Auswertungen (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let documents: typeof import("../belege/documents.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let kosten: typeof import("../auswertungen/kostenstellen-euer.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
  let dbModul: typeof import("../../db/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let laufend = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    documents = await import("../belege/documents.ts");
    cancellation = await import("../belege/cancellation.ts");
    reports = await import("../auswertungen/reports.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    kosten = await import("../auswertungen/kostenstellen-euer.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
    dbModul = await import("../../db/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist", kleinunternehmer = false) {
    await leeren(sql)`truncate document_cancellations, document_settlements, year_closings, write_offs, allocations,
      bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, documents, document_amounts,
      document_splits, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform,
                                   kleinunternehmer, datev_berater_nr, datev_mandant_nr)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, 'einzelunternehmen', ${kleinunternehmer}, '29098', '55003')`;
    await sql`insert into bank_accounts (id, name, iban, purpose) values ('00000000-0000-4000-8000-000000000001', 'Girokonto', 'DE12120300001234567890', 'geschaeft')`;
  }

  /** Umsatz auf dem Geschäftskonto; Ausgaben negativ */
  async function umsatz(tag: string, betrag: number, zweck: string, name = "Funknetz Mobil") {
    const nr = `t-${laufend++}`;
    const [zeile] = await sql<{ id: string }[]>`
      with i as (insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
        values ('00000000-0000-4000-8000-000000000001', ${nr}, ${nr}, 'dkb', 1, 0) returning id)
      insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, dedup_hash)
      select '00000000-0000-4000-8000-000000000001', id, ${tag}, ${betrag}, ${name}, ${zweck}, ${nr} from i returning id`;
    return zeile!.id;
  }

  /** Aufladung über das Bankkonto, gebucht am Tag der Zahlung; gibt die Zuordnung zurück */
  async function aufladung(tag: string, betrag: number, kategorie = "telefon", name = "Funknetz Mobil") {
    const transactionId = await umsatz(tag, -betrag, "Guthaben aufladen", name);
    await bank.allocate(actor, { kind: "aufladung", transactionId, amount: -betrag, kategorie: { kategorie: kategorie as "telefon", steuersatz: 0 } });
    const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    return zuordnung!.id;
  }

  /** Gebuchter Beleg über die Bank */
  async function beleg(tag: string, netto: number, steuer: number, mehr: Partial<Parameters<typeof mitKontierung>[0]> = {}) {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, laufend % 251, Math.floor(laufend / 251)]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `rechnung-${laufend++}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Funknetz Mobil",
        supplierUstId: "",
        invoiceNumber: `FM-${laufend}`,
        documentDate: tag,
        dueDate: null,
        category: "telefon",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: netto, tax: steuer }],
        ...mehr,
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  const verrechne = (documentId: string, allocationId: string, amount: number, date: string) =>
    bank.settleWithTopUp(actor, { documentId, allocationId, amount, date });
  const ausgaben = async (year: number) => (await reports.euerForYear(year)).ausgaben.reduce((s, l) => s + l.amount, 0);
  const abweichungen = async (year: number) => abgleich.abweichungen((await abgleich.euerAbgleich(year)).zeilen);

  /** Aufladung 90 € und verrechneter Beleg in 2025, aufgehoben und storniert im Januar 2026 */
  async function aufgehobenUndStorniert(betrag: number, mehr: Parameters<typeof beleg>[3] = {}) {
    const guthaben = await aufladung("2025-11-10", 90_00);
    const rechnung = await beleg("2025-12-15", 25_21, 4_79, mehr);
    const { id } = await verrechne(rechnung, guthaben, betrag, "2025-12-15");
    const vorher = await ausgaben(2025);
    await sql`insert into year_closings (year) values (2025)`;
    await bank.reverseSettlement(actor, id, "2026-01-08", "Falscher Beleg");
    await cancellation.cancelDocument(actor, rechnung, { reason: "Falscher Beleg" }, "2026-01-08");
    return vorher;
  }

  it.each([
    ["SKR03", "ist", 30_00],
    ["SKR04", "soll", 30_00],
    ["SKR03", "soll", 10_01],
  ] as const)("%s, %s: Aufheben und Belegstorno im Folgejahr ändern das abgeschlossene Jahr nicht (%i Cent)", async (kr, versteuerung, betrag) => {
    await firma(kr, versteuerung);
    expect(await aufgehobenUndStorniert(betrag)).toBe(90_00);
    expect([await ausgaben(2025), await ausgaben(2026)]).toEqual([90_00, 0]);
    expect([await abweichungen(2025), await abweichungen(2026)]).toEqual([[], []]);
  });

  // Der private Teil war 2025 keine Ausgabe, mit der Aufhebung ist er 2026 wieder eine
  it.each([30_00, 10_01])("mit privatem Teil bleibt das abgeschlossene Jahr nach dem Belegstorno ebenso gleich (%i Cent)", async (betrag) => {
    await firma();
    const vorher = await aufgehobenUndStorniert(betrag, { privateShare: 40 });
    expect([await ausgaben(2025), await ausgaben(2026)]).toEqual([vorher, 90_00 - vorher]);
    expect([await abweichungen(2025), await abweichungen(2026)]).toEqual([[], []]);
  });

  it("stornierte Belege und Entwürfe verbrauchen kein Guthaben", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 90_00);
    const storniert = await beleg("2026-04-01", 25_21, 4_79);
    await cancellation.cancelDocument(actor, storniert, { reason: "Doppelt erfasst" }, "2026-04-02");
    const { id: entwurf } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 250, 250]), filename: "entwurf.jpg" });

    expect([await bank.topUpCandidates(storniert), await bank.topUpCandidates(entwurf)]).toEqual([[], []]);
    await expect(verrechne(storniert, guthaben, 30_00, "2026-04-02")).rejects.toThrow(/storniert/);
    await expect(verrechne(entwurf, guthaben, 10_00, "2026-04-02")).rejects.toThrow(/nicht gebucht/);
  });

  it("nach dem Umbuchen einer Zahlung zählt der Tag, an dem sie Aufladung wurde", async () => {
    await firma();
    const transactionId = await umsatz("2026-03-02", -90_00, "Guthaben aufladen");
    const kategorie = { kategorie: "telefon", steuersatz: 0 } as const;
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -90_00, kategorie });
    const [falsch] = await sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    await bank.reverseAllocation(actor, falsch!.id, "2026-05-04");
    await bank.allocate(actor, { kind: "aufladung", transactionId, amount: -90_00, kategorie });
    const rechnung = await beleg("2026-04-01", 25_21, 4_79);

    const [kandidat] = await bank.topUpCandidates(rechnung);
    expect(kandidat).toMatchObject({ earliest: "2026-05-04", rest: 90_00 });
    await expect(verrechne(rechnung, kandidat!.id, 30_00, "2026-05-03")).rejects.toThrow(/vor dem/);
    await verrechne(rechnung, kandidat!.id, 30_00, "2026-05-04");
    expect(await ausgaben(2026)).toBe(90_00);
    expect(await abweichungen(2026)).toEqual([]);
  });

  it("Leistung noch nicht ausgeführt: Vorsteuer mit der Verrechnung, zurück mit dem Aufheben, sonst zur Leistung", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 119_00);
    const rechnung = await beleg("2026-04-01", 100_00, 19_00, { serviceFrom: "2026-06-01", serviceTo: "2026-06-30" });
    const { id } = await verrechne(rechnung, guthaben, 59_50, "2026-04-10");
    const kz66 = async (month: number) => (await figures.computeVatFigures({ year: 2026, month })).kz66;
    expect([await kz66(4), await kz66(5), await kz66(6)]).toEqual([9_50, 0, 9_50]);

    await bank.reverseSettlement(actor, id, "2026-05-04");
    expect([await kz66(4), await kz66(5), await kz66(6)]).toEqual([9_50, -9_50, 19_00]);
    expect(await abweichungen(2026)).toEqual([]);
  });

  it("Kostenstellen: Die Zeile an der Kategorie der Aufladung führt zur Buchung, die am Beleg zum Beleg", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 90_00);
    const rechnung = await beleg("2026-04-01", 25_21, 4_79);
    await verrechne(rechnung, guthaben, 30_00, "2026-04-01");
    const [buchung] = await sql<{ id: string }[]>`select id from journal_entries where source_type = 'verrechnung'`;

    const zeilen = await kosten.kostenstellenEuer("2026-04-01", "2026-04-30", dbModul.db);
    expect(zeilen.filter((z) => z.betrag < 0).map((z) => [z.betrag, z.buchungId, z.belegId])).toEqual([[-30_00, buchung!.id, null]]);
    expect(new Set(zeilen.filter((z) => z.betrag > 0).map((z) => z.belegId))).toEqual(new Set([rechnung]));
  });
});
