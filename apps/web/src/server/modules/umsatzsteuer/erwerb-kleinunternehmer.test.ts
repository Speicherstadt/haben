import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, ohneTrigger, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Innergemeinschaftlicher Erwerb als Kleinunternehmer (#4171): Die Steuer nach § 1 Abs. 1 Nr. 5 UStG schuldet er trotz § 19
 * UStG, abziehen darf er sie nicht. Sie gehört zu den Kosten der Ware, steht in Kz 89/93 ohne Kz 61 und zählt in der EÜR erst
 * mit der Zahlung ans Finanzamt (Anleitung zur Anlage EÜR 2026, Zeilen 58 und 59).
 */

const KONTEN = {
  SKR03: { waren: "3200", buero: "4930", erwerbsteuer19: "1774", erwerbsteuer7: "1772", verbindlichkeiten: "1600" },
  SKR04: { waren: "5200", buero: "6815", erwerbsteuer19: "3804", erwerbsteuer7: "3802", verbindlichkeiten: "3300" },
} as const;
type Kontenrahmen = keyof typeof KONTEN;

const SEPTEMBER = { year: 2026, month: 9 };
const OKTOBER = { year: 2026, month: 10 };

describe.skipIf(!testDatabaseUrl)("Innergemeinschaftlicher Erwerb als Kleinunternehmer (Postgres)", () => {
  let documents: typeof import("../belege/documents.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let figures: typeof import("./vat-figures.ts");
  let vat: typeof import("./vat.ts");
  let vermerk: typeof import("./vermerk.ts");
  let zahllast: typeof import("./zahllast.ts");
  let zeitraum: typeof import("./zeitraum.ts");
  let mcp: typeof import("../mcp/voranmeldung.ts");
  let annual: typeof import("../jahreserklaerung/annual.ts");
  let bank: typeof import("../bank/index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let datev: typeof import("../auswertungen/datev-export.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let nummer = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../belege/documents.ts");
    cancellation = await import("../belege/cancellation.ts");
    figures = await import("./vat-figures.ts");
    vat = await import("./vat.ts");
    vermerk = await import("./vermerk.ts");
    zahllast = await import("./zahllast.ts");
    zeitraum = await import("./zeitraum.ts");
    mcp = await import("../mcp/voranmeldung.ts");
    annual = await import("../jahreserklaerung/annual.ts");
    bank = await import("../bank/index.ts");
    reports = await import("../auswertungen/reports.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    datev = await import("../auswertungen/datev-export.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: Kontenrahmen, versteuerung: "ist" | "soll", { ohneVorsteuerabzug = false, kleinunternehmer = true } = {}) {
    await leeren(sql)`truncate document_cancellations, allocations, bank_transactions, bank_imports, bank_accounts, asset_depreciations, assets,
      journal_lines, journal_entries, document_amounts, documents, vat_returns, vat_frequencies, company,
      audit_log, audit_chain, kleinunternehmer_changes cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, kleinunternehmer, ohne_vorsteuerabzug, datev_berater_nr, datev_mandant_nr)
      values (1, 'Testfirma', ${versteuerung}, ${kontenrahmen}, ${kleinunternehmer}, ${ohneVorsteuerabzug}, '1001', '10001')`;
  }

  /** Ware für 1.000,00 € aus den Niederlanden vom 15.09.2026; mit negativem Netto die Gutschrift dazu */
  async function erwerb({
    net = 100_000,
    rate = 1900 as 1900 | 700,
    date = "2026-09-15",
    category = "wareneinkauf" as "wareneinkauf" | "buero" | "anlage",
  } = {}) {
    nummer++;
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, nummer]),
      filename: `erwerb-${nummer}.jpg`,
    });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Hollandse Hardware B.V.",
        supplierUstId: "NL123456789B01",
        invoiceNumber: `NL-${nummer}`,
        documentDate: date,
        dueDate: null,
        category,
        payment: "bank",
        note: "",
        reverseCharge: "ig_erwerb",
        asset: category === "anlage" ? { name: "Server", kind: "edv", method: "linear", usefulLifeMonths: 36 } : null,
        amounts: [{ taxRate: rate, net, tax: Math.round((net * rate) / 10_000) }],
      }),
    );
    return id;
  }

  async function gebucht(eingabe: Parameters<typeof erwerb>[0] = {}) {
    const id = await erwerb(eingabe);
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Buchungszeilen je Konto und Steuerschlüssel, Soll positiv */
  const zeilen = async (id: string) =>
    (
      await sql`select l.account, l.tax_code, sum(l.debit - l.credit)::int as saldo from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_id = ${id} group by l.account, l.tax_code order by l.account, l.tax_code nulls last`
    ).map((l) => [l.account, l.tax_code, l.saldo]);

  /** Umsatz auf dem Bankkonto, negativ ein Abgang; `tag` als TT.MM.JJ */
  async function umsatz(tag: string, name: string, betrag: string): Promise<string> {
    const zweck = `Zahlung ${name} ${tag}`;
    const bytes = new TextEncoder().encode(
      `"Girokonto";"DE89370400440532013000"\n\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n"${tag}";"${tag}";"Gebucht";"Testfirma";"${name}";"${zweck}";"${betrag.startsWith("-") ? "Ausgang" : "Eingang"}";"DE02100100100006820101";"${betrag}";"";"";""\n`,
    );
    await bank.importStatement(actor, { bytes, filename: "konto.csv" }, null);
    const [zeile] = await sql`select id from bank_transactions where purpose = ${zweck}`;
    return zeile!.id;
  }

  async function euerBetraege() {
    const euer = await reports.euerForYear(2026);
    const betrag = (key: string) => [...euer.einnahmen, ...euer.ausgaben].find((l) => l.key === key)?.amount ?? 0;
    return {
      waren: betrag("ausgabe:wareneinkauf"),
      vorsteuer: betrag("vorsteuer"),
      gezahlteUst: betrag("gezahlteUst"),
      vereinnahmteUst: betrag("vereinnahmteUst"),
    };
  }

  /** Journal und Voranmeldung stimmen in jedem Posten überein */
  async function abgeglichen(...zeitraeume: { year: number; month: number }[]) {
    for (const zeitraum of zeitraeume)
      for (const zeile of (await abgleich.vatAbgleich(zeitraum)).zeilen) expect(zeile.journal - zeile.quelle, `${zeitraum.month}: ${zeile.posten}`).toBe(0);
  }

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    const k = KONTEN[kontenrahmen];
    for (const versteuerung of ["ist", "soll"] as const) {
      it(`${kontenrahmen}, ${versteuerung}: 1.000,00 € Ware in Kz 89, 190,00 € Steuer als Kosten, nichts in Kz 61`, async () => {
        await reset(kontenrahmen, versteuerung);
        const id = await gebucht();
        expect(await zeilen(id)).toEqual(
          [
            [k.waren, "IGE19", 100_000],
            [k.waren, "keineVSt", 19_000],
            [k.erwerbsteuer19, "IGE19", -19_000],
            [k.verbindlichkeiten, null, -100_000],
          ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        );
        const september = await figures.computeVatFigures(SEPTEMBER);
        expect(september).toMatchObject({ kz89: 100_000, tax89: 19_000, kz93: 0, kz61: 0, kz66: 0, kz46: 0, kz67: 0 });
        expect((await vat.computedValues(SEPTEMBER)).kz83).toBe(19_000);
        await abgeglichen(SEPTEMBER, OKTOBER);

        // Bezahlt im Oktober: an den Lieferanten 1.000,00 €, danach die Voranmeldung September mit 190,00 €
        expect(await euerBetraege()).toMatchObject({ waren: 0, gezahlteUst: 0 });
        await bank.allocate(actor, {
          kind: "document",
          transactionId: await umsatz("05.10.26", "Hollandse Hardware", "-1.000,00"),
          documentId: id,
          amount: -100_000,
        });
        expect(await euerBetraege()).toEqual({ waren: 100_000, vorsteuer: 0, gezahlteUst: 0, vereinnahmteUst: 0 });
        await bank.allocate(actor, {
          kind: "ustVorauszahlung",
          transactionId: await umsatz("12.10.26", "Finanzamt Regensburg", "-190,00"),
          amount: -19_000,
        });
        expect(await euerBetraege()).toEqual({ waren: 100_000, vorsteuer: 0, gezahlteUst: 19_000, vereinnahmteUst: 0 });

        // DATEV: eigene Zeilen ohne BU-Schlüssel, damit DATEV die Steuer nicht noch einmal rechnet
        const { bytes } = await datev.datevExport(2026, new Date("2026-11-05T10:00:00Z"));
        const waren = new TextDecoder("latin1")
          .decode(bytes)
          .split("\r\n")
          .slice(2)
          .map((zeile) => zeile.split(";"))
          .filter((f) => f[6] === k.waren || f[7] === k.waren);
        expect(waren.map((f) => f[0]).sort()).toEqual(["1000,00", "190,00"]);
        expect(waren.every((f) => f[8] === "" || f[8] === '""')).toBe(true);
      }, 60_000);

      it(`${kontenrahmen}, ${versteuerung}: Storno und Gutschrift nehmen Kosten und Steuer zurück`, async () => {
        await reset(kontenrahmen, versteuerung);
        const storniert = await gebucht({ net: 10_000, rate: 700, category: "buero" });
        expect(await figures.computeVatFigures(SEPTEMBER)).toMatchObject({ kz93: 10_000, tax93: 700, kz61: 0 });
        // September schon gemeldet: Der Storno steht im Oktober
        await sql`insert into vat_returns (year, month, status, source, sent_at, locked_at) values (2026, 9, 'sent', 'manuell', now(), now())`;
        await cancellation.cancelDocument(actor, storniert, { reason: "Falsch erfasst" }, "2026-10-05");
        expect(await figures.computeVatFigures(OKTOBER)).toMatchObject({ kz93: -10_000, tax93: -700, kz61: 0 });
        const salden = await sql`select l.account, sum(l.debit - l.credit)::int as saldo from journal_lines l group by l.account`;
        expect(salden.filter((s) => s.saldo !== 0)).toEqual([]);

        const gutschrift = await gebucht({ net: -40_000, date: "2026-10-20" });
        expect((await zeilen(gutschrift)).filter(([konto]) => konto === k.waren || konto === k.erwerbsteuer19)).toEqual([
          [k.erwerbsteuer19, "IGE19", 7_600],
          [k.waren, "IGE19", -40_000],
          [k.waren, "keineVSt", -7_600],
        ]);
        expect(await figures.computeVatFigures(OKTOBER)).toMatchObject({ kz89: -40_000, tax89: -7_600, kz61: 0 });
        await abgeglichen(SEPTEMBER, OKTOBER);
        expect(await euerBetraege()).toMatchObject({ waren: 0, gezahlteUst: 0 });
        await bank.allocate(actor, {
          kind: "document",
          transactionId: await umsatz("26.10.26", "Hollandse Hardware", "400,00"),
          documentId: gutschrift,
          amount: 40_000,
        });
        expect(await euerBetraege()).toEqual({ waren: -40_000, vorsteuer: 0, gezahlteUst: 0, vereinnahmteUst: 0 });
      }, 60_000);
    }
  }

  // Befreit und trotzdem anzumelden (§ 18 Abs. 4a UStG): Rücklage und MCP zeigen das Quartal, der Vermerk nimmt es an
  it("befreit: Das Quartal mit dem Erwerb zählt zur offenen Umsatzsteuer und lässt sich als abgegeben vermerken", async () => {
    await reset("SKR03", "ist");
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
    await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency: "keine" });
    await gebucht();
    const quartal = { year: 2026, month: 43 };
    expect(await zahllast.offeneUmsatzsteuer("2026-11-02")).toMatchObject({ betrag: 19_000, bis: { year: 2026, month: 9 } });
    expect(await mcp.filingPeriod("2026-11-02")).toEqual(quartal);

    const entwurf = await vat.saveDraft(actor, quartal, { mode: "berechnet" });
    const vermerkt = await vermerk.vermerkeAbgabe(
      actor,
      entwurf.id,
      {
        filedOn: "2026-10-08",
        transferTicket: "et4171erwerbku01",
        kz83: 19_000,
        file: { bytes: new TextEncoder().encode("%PDF-1.4\n% Protokoll\n%%EOF\n"), filename: "protokoll.pdf" },
      },
      "2026-11-02",
    );
    expect(vermerkt).toMatchObject({ status: "sent", month: 43, kz89: 100_000, kz61: 0, kz83: 19_000 });
  }, 60_000);

  it("Jahreserklärung: mit Erwerbsteuer abzugeben, ohne sie nicht (§ 18 Abs. 4a UStG)", async () => {
    await reset("SKR03", "ist");
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
    const ust = async () => (await annual.annualOverview(2026, "2027-03-01")).ust;
    expect(await ust()).toMatchObject({ geschuldet: false });
    await gebucht();
    const { geschuldet, issues, abschluss } = await ust();
    expect({ geschuldet, abschluss }).toEqual({ geschuldet: true, abschluss: 19_000 });
    expect(issues.map((i) => i.text).join(" ")).toMatch(
      /Für 2026 gibst du auch als Kleinunternehmer eine Umsatzsteuererklärung ab, weil du selbst Umsatzsteuer schuldest/,
    );
  }, 60_000);

  it("auch mit „Ohne Vorsteuerabzug“ in den Firmendaten bucht der Kleinunternehmer den Erwerb", async () => {
    await reset("SKR03", "ist", { ohneVorsteuerabzug: true });
    await gebucht();
    expect(await figures.computeVatFigures(SEPTEMBER)).toMatchObject({ kz89: 100_000, tax89: 19_000, kz61: 0 });
  }, 30_000);

  /** Verlauf aus Tag und Stand ab diesem Tag; Abschalten nennt seinen Tag, Einschalten gilt ab dem 1. Januar */
  async function verlauf(...wechsel: [string, boolean][]) {
    await ohneTrigger(sql, async (tx) => {
      await tx`delete from kleinunternehmer_changes`;
      for (const [i, [tag, kleinunternehmer]] of wechsel.entries())
        await tx`insert into kleinunternehmer_changes (id, effective_date, kleinunternehmer, explicit_date)
          values (${900_001 + i}, ${tag}, ${kleinunternehmer}, ${!kleinunternehmer})`;
    });
  }

  // Der Abzug richtet sich nach dem Tag der Leistung (Abschn. 15.1 Abs. 5 und 6 UStAE), nicht nach dem Tag des Buchens
  it("Ware aus dem Jahr vor dem Wechsel zum Kleinunternehmer: mit Vorsteuer in Kz 61", async () => {
    await reset("SKR03", "ist");
    await verlauf(["2024-01-01", false], ["2026-03-10", true]);
    await gebucht({ date: "2025-12-10" });
    expect(await figures.computeVatFigures({ year: 2025, month: 12 })).toMatchObject({ kz89: 100_000, tax89: 19_000, kz61: 19_000 });
    // Der Wechsel gilt ab dem 1. Januar, auch wenn er erst im März gespeichert ist
    await gebucht({ date: "2026-02-10" });
    expect(await figures.computeVatFigures({ year: 2026, month: 2 })).toMatchObject({ kz89: 100_000, kz61: 0 });
    // Bis Juni 2025 schon einmal Kleinunternehmer: Für die Ware vom März gab es keinen Abzug
    await verlauf(["2024-01-01", true], ["2025-07-01", false], ["2026-01-08", true]);
    await gebucht({ date: "2025-03-10" });
    expect(await figures.computeVatFigures({ year: 2025, month: 3 })).toMatchObject({ kz89: 100_000, kz61: 0 });
    await gebucht({ date: "2025-08-10" });
    expect(await figures.computeVatFigures({ year: 2025, month: 8 })).toMatchObject({ kz89: 100_000, kz61: 19_000 });
  }, 60_000);

  it("eine Anlage und wer ohne Kleinunternehmer zu sein nur steuerfreie Umsätze hat: weiter nicht unterstützt", async () => {
    await reset("SKR04", "soll");
    await expect(documents.bookDocument(actor, await erwerb({ category: "anlage" }))).rejects.toThrow("Erwerb einer Anlage ohne Vorsteuerabzug");
    await reset("SKR04", "soll", { kleinunternehmer: false, ohneVorsteuerabzug: true });
    await expect(documents.bookDocument(actor, await erwerb())).rejects.toThrow("mit nur steuerfreien Umsätzen");
    expect(await sql`select count(*)::int as n from journal_entries`).toEqual([{ n: 0 }]);
  }, 30_000);
});
