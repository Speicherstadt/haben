import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Eine Aufladung mit der späteren Rechnung verrechnen (#1908): Die Rechnung verbraucht das Guthaben, es fließt kein Geld.
 * Gebucht wird Verbindlichkeiten an das Aufwandskonto der Aufladung. Der Aufwand zählt damit einmal, im Jahr der Zahlung
 * (§ 11 Abs. 2 Satz 1 EStG, R 4.5 Abs. 2 Satz 2 EStR); die Vorsteuer kommt aus der Rechnung (§ 3 Abs. 15, § 15 Abs. 1
 * Satz 1 Nr. 1 UStG).
 */
describe.skipIf(!testDatabaseUrl)("Aufladung mit einer Rechnung verrechnen (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let documents: typeof import("../belege/documents.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let datev: typeof import("../auswertungen/datev-export.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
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
    datev = await import("../auswertungen/datev-export.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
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
  const rest = async (documentId: string, allocationId: string) => (await bank.topUpCandidates(documentId)).find((k) => k.id === allocationId)?.rest ?? 0;
  /** Buchungszeilen der Verrechnungen als Konto/Soll/Haben/Schlüssel */
  const buchungen = async () =>
    (
      await sql<{ z: string }[]>`select l.account || '/' || l.debit || '/' || l.credit || '/' || coalesce(l.tax_code, '') as z
        from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_type = 'verrechnung' order by e.date, e.reverses_id nulls first, l.debit desc`
    ).map((r) => r.z);
  const ausgabe = (euer: Awaited<ReturnType<typeof reports.euerForYear>>, key: string) => euer.ausgaben.find((l) => l.key === key)?.amount ?? 0;
  const summeAusgaben = (euer: Awaited<ReturnType<typeof reports.euerForYear>>) => euer.ausgaben.reduce((s, l) => s + l.amount, 0);
  const keineAbweichung = async (year: number, month: number) => {
    expect(abgleich.abweichungen((await abgleich.vatAbgleich({ year, month })).zeilen)).toEqual([]);
    expect(abgleich.abweichungen((await abgleich.euerAbgleich(year)).zeilen)).toEqual([]);
  };

  it.each([
    ["SKR03", "ist", { verbindlichkeit: "1600", telefon: "4920" }],
    ["SKR04", "soll", { verbindlichkeit: "3300", telefon: "6805" }],
  ] as const)("%s, %s: Rechnung im Folgejahr, Aufwand zählt einmal im Jahr der Aufladung", async (kr, versteuerung, konten) => {
    await firma(kr, versteuerung);
    const guthaben = await aufladung("2025-12-10", 90_00);
    const rechnung = await beleg("2026-01-15", 25_21, 4_79);

    await verrechne(rechnung, guthaben, 30_00, "2026-01-15");

    expect(await bank.openAmount(rechnung)).toBe(0);
    expect(await rest(await beleg("2026-02-15", 25_21, 4_79), guthaben)).toBe(60_00);
    // Verbindlichkeit an das Aufwandskonto der Aufladung, brutto und ohne Vorsteuer
    expect(await buchungen()).toEqual([`${konten.verbindlichkeit}/3000/0/`, `${konten.telefon}/0/3000/keineVSt`]);

    const vorher = await reports.euerForYear(2025);
    expect([ausgabe(vorher, "ausgabe:telefon"), ausgabe(vorher, "vorsteuer")]).toEqual([90_00, 0]);
    const jahr = await reports.euerForYear(2026);
    expect([ausgabe(jahr, "ausgabe:telefon"), ausgabe(jahr, "vorsteuer"), summeAusgaben(jahr)]).toEqual([-4_79, 4_79, 0]);

    // Die Vorsteuer kommt aus dem Beleg, nicht aus Aufladung oder Verrechnung
    expect((await figures.computeVatFigures({ year: 2025, month: 12 })).kz66).toBe(0);
    expect((await figures.computeVatFigures({ year: 2026, month: 1 })).kz66).toBe(4_79);
    await keineAbweichung(2025, 12);
    await keineAbweichung(2026, 1);
  });

  it("gleicht einen Beleg mit mehreren Aufladungen aus und höchstens bis zu deren Rest", async () => {
    await firma();
    const erste = await aufladung("2026-03-02", 20_00);
    const zweite = await aufladung("2026-03-20", 50_00);
    const rechnung = await beleg("2026-04-01", 50_00, 9_50);

    await expect(verrechne(rechnung, erste, 20_01, "2026-04-01")).rejects.toThrow(/Mehr als 20,00/);
    await verrechne(rechnung, erste, 20_00, "2026-04-01");
    await expect(verrechne(rechnung, erste, 1, "2026-04-01")).rejects.toThrow(/aufgebraucht/);
    // Höchstens der offene Rest des Belegs, auch wenn das Guthaben reicht
    await expect(verrechne(rechnung, zweite, 39_51, "2026-04-01")).rejects.toThrow(/Mehr als 39,50/);
    await verrechne(rechnung, zweite, 39_50, "2026-04-01");

    expect(await bank.openAmount(rechnung)).toBe(0);
    const naechste = await beleg("2026-05-01", 50_00, 9_50);
    expect((await bank.topUpCandidates(naechste)).map((k) => [k.id, k.rest])).toEqual([[zweite, 10_50]]);
    const euer = await reports.euerForYear(2026);
    expect(summeAusgaben(euer)).toBe(70_00);
    expect(ausgabe(euer, "vorsteuer")).toBe(9_50);
    await keineAbweichung(2026, 4);
  });

  it("lässt den Rest des Belegs für die Bankzahlung offen", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 20_00);
    const rechnung = await beleg("2026-04-01", 50_00, 9_50);
    await verrechne(rechnung, guthaben, 20_00, "2026-04-01");
    expect(await bank.openAmount(rechnung)).toBe(39_50);

    const transactionId = await umsatz("2026-04-05", -39_50, "Rest");
    await bank.allocate(actor, { kind: "document", transactionId, amount: -39_50, documentId: rechnung });

    expect(await bank.openAmount(rechnung)).toBe(0);
    // Gezahlt sind 59,50 € in zwei Beträgen, der Aufwand zählt einmal: netto 50,00 € und Vorsteuer 9,50 €
    const euer = await reports.euerForYear(2026);
    expect([ausgabe(euer, "ausgabe:telefon"), ausgabe(euer, "vorsteuer")]).toEqual([50_00, 9_50]);
    await keineAbweichung(2026, 4);
  });

  it("hebt die Verrechnung mit einer Gegenzeile am Tag der Aufhebung auf, auch im Folgejahr", async () => {
    await firma();
    const guthaben = await aufladung("2025-11-10", 90_00);
    const rechnung = await beleg("2025-12-15", 25_21, 4_79);
    const { id } = await verrechne(rechnung, guthaben, 30_00, "2025-12-15");

    await bank.reverseSettlement(actor, id, "2026-01-08", "falsche Aufladung");

    expect(await bank.openAmount(rechnung)).toBe(30_00);
    expect(await rest(rechnung, guthaben)).toBe(90_00);
    const zeilen = await bank.listSettlements(rechnung);
    expect(zeilen.map((z) => [z.date, z.amount, z.reversesId, z.note])).toEqual([
      ["2025-12-15", -30_00, null, ""],
      ["2026-01-08", 30_00, id, "Aufhebung (falsche Aufladung)"],
    ]);
    expect(zeilen[0]).toMatchObject({ counterAllocationId: guthaben, topUpDate: "2025-11-10", topUpCounterparty: "Funknetz Mobil", topUpAmount: -90_00 });
    // Die Gegenbuchung dreht beide Zeilen um, das alte Jahr bleibt unverändert
    expect(await buchungen()).toEqual(["1600/3000/0/", "4920/0/3000/keineVSt", "4920/3000/0/keineVSt", "1600/0/3000/"]);
    expect(summeAusgaben(await reports.euerForYear(2025))).toBe(90_00);
    expect(summeAusgaben(await reports.euerForYear(2026))).toBe(0);
    await expect(bank.reverseSettlement(actor, id, "2026-01-08")).rejects.toThrow(/bereits aufgehoben/);
    // Danach lässt sich neu verrechnen, frühestens am Tag der Aufhebung; das gilt für den Beleg und für die Aufladung
    expect(await bank.topUpCandidates(rechnung)).toMatchObject([{ id: guthaben, earliest: "2026-01-08", suggested: "2026-01-08" }]);
    await expect(verrechne(rechnung, guthaben, 30_00, "2026-01-07")).rejects.toThrow(/vor dem 08\.01\.2026/);
    const andere = await aufladung("2025-11-12", 30_00);
    await expect(verrechne(rechnung, andere, 30_00, "2025-12-15")).rejects.toThrow(/vor dem 08\.01\.2026/);
    const zweite = await beleg("2025-12-20", 25_21, 4_79);
    await expect(verrechne(zweite, guthaben, 30_00, "2025-12-20")).rejects.toThrow(/vor dem 08\.01\.2026/);
    await verrechne(rechnung, guthaben, 30_00, "2026-01-08");
    expect(await bank.openAmount(rechnung)).toBe(0);
    await keineAbweichung(2025, 12);
    await keineAbweichung(2026, 1);
  });

  it("sperrt das Aufheben der Aufladung und den Belegstorno, solange verrechnet ist", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 90_00);
    const rechnung = await beleg("2026-04-01", 25_21, 4_79);
    const { id } = await verrechne(rechnung, guthaben, 30_00, "2026-04-01");

    await expect(bank.reverseAllocation(actor, guthaben, "2026-04-02")).rejects.toThrow(/hebe zuerst die Verrechnung auf/);
    await expect(cancellation.cancelDocument(actor, rechnung, { reason: "Doppelt erfasst" }, "2026-04-02")).rejects.toThrow(
      /Hebe erst die Verrechnung am Beleg auf/,
    );

    await bank.reverseSettlement(actor, id, "2026-04-02");
    await bank.reverseAllocation(actor, guthaben, "2026-04-02");
    await cancellation.cancelDocument(actor, rechnung, { reason: "Doppelt erfasst" }, "2026-04-02");
    // Eine aufgehobene Aufladung ist kein Guthaben mehr
    expect(await bank.topUpCandidates(await beleg("2026-05-01", 25_21, 4_79))).toEqual([]);
    expect(summeAusgaben(await reports.euerForYear(2026))).toBe(0);
  });

  it("lehnt ab, was sich nicht verrechnen lässt", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 900_00);
    const rechnung = await beleg("2026-04-01", 25_21, 4_79);
    // Nicht vor dem späteren Tag von Beleg und Aufladung, nicht in der Zukunft
    await expect(verrechne(rechnung, guthaben, 30_00, "2026-03-31")).rejects.toThrow(/vor dem/);
    await expect(verrechne(rechnung, guthaben, 30_00, "2099-01-01")).rejects.toThrow(/Zukunft/);
    const spaeter = await aufladung("2026-04-20", 30_00);
    await expect(verrechne(rechnung, spaeter, 30_00, "2026-04-19")).rejects.toThrow(/vor dem/);
    // Anlagegüter zählen über die AfA, nicht mit der Zahlung (§ 4 Abs. 3 Satz 3 EStG)
    const anlage = await beleg("2026-04-02", 700_00, 133_00, {
      category: "anlage",
      asset: { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 60 },
    });
    await expect(verrechne(anlage, guthaben, 100_00, "2026-04-02")).rejects.toThrow(/Anlagegut/);
    expect(await bank.topUpCandidates(anlage)).toEqual([]);
    // Eine Gutschrift verbraucht kein Guthaben
    const gutschrift = await beleg("2026-04-03", -10_00, -1_90);
    await expect(verrechne(gutschrift, guthaben, 11_90, "2026-04-03")).rejects.toThrow(/Gutschrift/);
    expect(await bank.topUpCandidates(gutschrift)).toEqual([]);
    // Bar bezahlt: kein offener Posten
    const bar = await beleg("2026-04-04", 10_00, 1_90, { payment: "privat" });
    await expect(verrechne(bar, guthaben, 11_90, "2026-04-04")).rejects.toThrow(/läuft nicht über die Bank/);
    // Eine andere Zuordnung ist keine Aufladung
    const transactionId = await umsatz("2026-04-05", -50_00, "Direkt");
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -50_00, kategorie: { kategorie: "telefon", steuersatz: 0 } });
    const [direkt] = await sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    await expect(verrechne(rechnung, direkt!.id, 30_00, "2026-04-05")).rejects.toThrow(/keine Aufladung/);
    // Abgeschlossenes Jahr
    await sql`insert into year_closings (year) values (2026)`;
    await expect(verrechne(rechnung, guthaben, 30_00, "2026-04-01")).rejects.toThrow(/abgeschlossen/);
    expect(await sql`select count(*)::int as n from document_settlements`).toEqual([{ n: 0 }]);
  });

  it("in GmbH und UG gibt es keine Verrechnung mit einer Aufladung", async () => {
    await firma();
    await sql`update company set rechtsform = 'gmbh'`;
    const rechnung = await beleg("2026-04-01", 25_21, 4_79);
    expect(await bank.topUpCandidates(rechnung)).toEqual([]);
    await expect(verrechne(rechnung, crypto.randomUUID(), 30_00, "2026-04-01")).rejects.toThrow(/GmbH und UG/);
  });

  it("verrechnet im Einzelunternehmen nur an Tagen, an denen die EÜR gilt, nach dem Wechsel zur Bilanz nicht mehr", async () => {
    await firma();
    const guthaben = await aufladung("2025-12-02", 90_00);
    const alt = await beleg("2025-12-20", 25_21, 4_79);
    const neu = await beleg("2026-01-15", 25_21, 4_79);
    // Den Wechsel sperren Trigger, sobald gebucht ist; hier zählt nur, was die Verrechnung daraus macht
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update company set bilanz_ab_jahr = 2026, bilanz_einstieg = 'wechsel'`;
    });
    expect(await bank.topUpCandidates(neu)).toEqual([]);
    await expect(verrechne(neu, guthaben, 30_00, "2026-01-15")).rejects.toThrow(/bilanzierst du/);
    await expect(verrechne(alt, guthaben, 30_00, "2026-01-02")).rejects.toThrow(/bilanzierst du/);
    expect(await bank.topUpCandidates(alt)).toMatchObject([{ id: guthaben, suggested: "2025-12-20" }]);
    await verrechne(alt, guthaben, 30_00, "2025-12-20");
    expect(await bank.openAmount(alt)).toBe(0);
  });

  it("schlägt den frühesten Tag vor, im abgeschlossenen Jahr heute, und kennzeichnet andere Anbieter", async () => {
    await firma();
    const fremd = await aufladung("2025-11-10", 50_00, "telefon", "Hosting Beispiel GmbH");
    const eigen = await aufladung("2025-12-10", 90_00);
    const rechnung = await beleg("2025-12-20", 25_21, 4_79);
    expect(await bank.topUpCandidates(rechnung)).toMatchObject([
      { id: eigen, sameSupplier: true, earliest: "2025-12-20", suggested: "2025-12-20" },
      { id: fremd, sameSupplier: false, earliest: "2025-12-20", suggested: "2025-12-20" },
    ]);
    await sql`insert into year_closings (year) values (2025)`;
    const [vorschlag] = await bank.topUpCandidates(rechnung);
    expect(vorschlag).toMatchObject({ id: eigen, earliest: "2025-12-20", suggested: today() });
    await verrechne(rechnung, eigen, 30_00, vorschlag!.suggested);
    expect(await bank.openAmount(rechnung)).toBe(0);
  });

  it("nimmt den privaten Teil einer Rechnung aus dem Aufwand", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 119_00);
    // 100,00 € netto + 19,00 €, zur Hälfte privat: Aufwand 50,00 €, Vorsteuer 9,50 €, Entnahme 59,50 €
    const rechnung = await beleg("2026-04-01", 100_00, 19_00, { privateShare: 50 });
    await verrechne(rechnung, guthaben, 119_00, "2026-04-01");
    const euer = await reports.euerForYear(2026);
    expect([ausgabe(euer, "ausgabe:telefon"), ausgabe(euer, "vorsteuer")]).toEqual([50_00, 9_50]);
    await keineAbweichung(2026, 4);
  });

  it("Kleinunternehmer: Aufwand brutto, einmal", async () => {
    await firma("SKR03", "ist", true);
    const guthaben = await aufladung("2026-03-02", 90_00);
    const rechnung = await beleg("2026-04-01", 25_21, 4_79);
    await verrechne(rechnung, guthaben, 30_00, "2026-04-01");
    const euer = await reports.euerForYear(2026);
    expect([ausgabe(euer, "ausgabe:telefon"), ausgabe(euer, "vorsteuer")]).toEqual([90_00, 0]);
    await keineAbweichung(2026, 4);
  });

  it("zieht die Vorsteuer einer noch nicht ausgeführten Leistung mit der Verrechnung", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 119_00);
    // Rechnung im April, Leistung im Juni: abziehbar, sobald Rechnung und Zahlung vorliegen (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG)
    const rechnung = await beleg("2026-04-01", 100_00, 19_00, { serviceFrom: "2026-06-01", serviceTo: "2026-06-30" });
    expect((await figures.computeVatFigures({ year: 2026, month: 4 })).kz66).toBe(0);
    await verrechne(rechnung, guthaben, 119_00, "2026-04-10");
    expect((await figures.computeVatFigures({ year: 2026, month: 4 })).kz66).toBe(19_00);
    expect((await figures.computeVatFigures({ year: 2026, month: 6 })).kz66).toBe(0);
    await keineAbweichung(2026, 4);
  });

  it("sperrt die Aufladung: zwei Verrechnungen zugleich verbrauchen den Rest nur einmal", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 40_00);
    const a = await beleg("2026-04-01", 25_21, 4_79);
    const b = await beleg("2026-04-02", 25_21, 4_79);
    const ergebnisse = await Promise.allSettled([verrechne(a, guthaben, 30_00, "2026-04-02"), verrechne(b, guthaben, 30_00, "2026-04-02")]);
    expect(ergebnisse.filter((e) => e.status === "fulfilled")).toHaveLength(1);
    expect(await sql`select sum(amount)::int as n from document_settlements`).toEqual([{ n: -30_00 }]);
  });

  it("steht mit Belegnummer und ohne Steuerschlüssel im DATEV-Stapel", async () => {
    await firma();
    const guthaben = await aufladung("2026-03-02", 90_00);
    const rechnung = await beleg("2026-04-01", 25_21, 4_79);
    await verrechne(rechnung, guthaben, 30_00, "2026-04-01");
    const [nummer] = await sql<{ n: string }[]>`select invoice_number as n from documents where id = ${rechnung}`;

    const stapel = parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes);
    const zeile = stapel.bookings.find((z) => z.text.startsWith("Verrechnung Guthaben"));
    expect(zeile).toMatchObject({ amount: 30_00, voucherField1: nummer!.n, buKey: "" });
    // Nicht als Aufladung zu lesen: daran erkennt das Archiv deren Zeile (#1356)
    expect(zeile!.text.startsWith("Aufladung Guthaben")).toBe(false);
  });
});
