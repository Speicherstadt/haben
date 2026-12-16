import { ACCOUNTS } from "@haben/core";
import { buildEInvoice } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sampleDocument } from "../../../../../../packages/dokumente/src/samples.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { StartInHaben } from "./fremdkorrektur-vor-start.ts";

/*
 * Storno oder Korrektur aus dem Fremdsystem zu einer Rechnung vor dem Start in Haben (#2911). Die Rechnung SHOP-1042 vom
 * 18. Dezember steht in den alten Büchern und ist dort bezahlt; Haben bucht ab dem 1. Januar (erste Buchung: eine Umbuchung zwischen den Privatkonten). Die
 * Korrektur SHOP-S-1042 vom 8. Januar mindert um 29,90 €, die Rückzahlung folgt am 9. Januar. Die Steuer mindert erst die
 * Rückzahlung, bei Soll wie bei Ist (UStAE 17.1 Abs. 2 Satz 3). Daten relativ zum laufenden Jahr wie in
 * kleinunternehmer-nach-wechsel.test.ts, weil „Regelbesteuerung ab“ nur zum 1. Januar des laufenden Jahres geht.
 */
describe.skipIf(!testDatabaseUrl)("Korrektur zu einer Rechnung vor dem Start übernehmen (Postgres, #2911)", () => {
  let sql: postgres.Sql;
  let korrektur: typeof import("./fremdkorrektur-vor-start.ts");
  let company: typeof import("../stammdaten/company.ts");
  let guard: typeof import("../auswertungen/settings-guard.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let manual: typeof import("../buchhaltung/manual.ts");
  let bank: typeof import("../bank/index.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let reports: typeof import("../auswertungen/index.ts");
  let foreign: typeof import("./fremdrechnung.ts");
  let archiv: typeof import("../archiv/index.ts");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const year = Number(today.slice(0, 4));
  const start = `${year}-01-01`;
  const rechnungsdatum = `${year - 1}-12-18`;
  const korrekturdatum = `${year}-01-08`;
  const rueckzahlung = `${year}-01-09`;
  const actor = "test:korrektur-vor-start";
  const iban = "DE89370400440532013000";
  const startInHaben: StartInHaben = async (q) => (await import("../auswertungen/index.ts")).startInHaben(q);

  beforeAll(async () => {
    sql = await setupTestDb();
    korrektur = await import("./fremdkorrektur-vor-start.ts");
    company = await import("../stammdaten/company.ts");
    guard = await import("../auswertungen/settings-guard.ts");
    contacts = await import("../stammdaten/contacts.ts");
    manual = await import("../buchhaltung/manual.ts");
    bank = await import("../bank/index.ts");
    vat = await import("../umsatzsteuer/index.ts");
    reports = await import("../auswertungen/index.ts");
    foreign = await import("./fremdrechnung.ts");
    archiv = await import("../archiv/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines,
      journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, inbox_outgoing, archive_files, vat_return_submissions, vat_returns,
      einrichtung, company, seals, audit_log, audit_chain cascade`;
  });

  type Firma = { kontenrahmen: "SKR03" | "SKR04"; versteuerung: "ist" | "soll"; kleinunternehmerBis?: boolean; eroeffnung?: boolean; startAm?: string };

  /** Firma, Kunde und (wenn gewollt) die erste Buchung am 1. Januar als Start in Haben; gibt den Kunden zurück */
  async function firma({ kontenrahmen, versteuerung, kleinunternehmerBis = false, eroeffnung = true, startAm = start }: Firma) {
    const input = company.companySchema.parse({
      ...(await company.loadCompany()),
      name: "Musterbetrieb Test",
      strasse: "Musterstraße 1",
      plz: "93047",
      ort: "Regensburg",
      email: "rechnung@example.com",
      steuernummer: "198/113/10010",
      bundesland: "BY",
      iban,
      kleinunternehmer: kleinunternehmerBis,
      kontenrahmen,
      versteuerung,
    });
    await guard.saveCompany(actor, input, today);
    // Bis Ende des Vorjahres Kleinunternehmer, ab 1. Januar regelbesteuert (#2772)
    if (kleinunternehmerBis) await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: start }, today);
    const k = ACCOUNTS[kontenrahmen];
    if (eroeffnung)
      await manual.createManualEntry(
        actor,
        {
          date: startAm,
          description: "Erste Buchung in Haben",
          lines: [
            { account: k.privatentnahmen, debit: 1_00, credit: 0 },
            { account: k.privateinlagen, debit: 0, credit: 1_00 },
          ],
        },
        today,
      );
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Musterkunde GmbH",
      strasse: "Beispielweg 2",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "kunde@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return id;
  }

  type Zeile = { description: string; quantity: number; unit: string; unitPrice: number; taxRate: 0 | 700 | 1900 };
  const webdesign: Zeile = { description: "Webdesign Dezember", quantity: 1000, unit: "Psch.", unitPrice: 25_13, taxRate: 1900 };

  /** Die Korrektur als ZUGFeRD aus dem Fremdsystem; Leistung im Dezember, Bezug auf SHOP-1042 (BT-25, BT-26) */
  async function datei(
    over: { lines?: Zeile[]; kleinunternehmer?: boolean; corrects?: { number: string; issueDate: string }; issueDate?: string; leistung?: [string, string] } = {},
  ) {
    const { pdf } = await buildEInvoice({
      ...sampleDocument({
        kind: "storno",
        number: "SHOP-S-1042",
        lines: over.lines ?? [webdesign],
        ...(over.kleinunternehmer ? { taxTreatment: "kleinunternehmer", exemptionReason: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet." } : {}),
      }),
      issueDate: over.issueDate ?? korrekturdatum,
      dueDate: over.issueDate ?? korrekturdatum,
      serviceFrom: over.leistung?.[0] ?? `${year - 1}-12-01`,
      serviceTo: over.leistung?.[1] ?? rechnungsdatum,
      corrects: over.corrects ?? { number: "SHOP-1042", issueDate: rechnungsdatum },
    });
    return { bytes: pdf, filename: "SHOP-S-1042.pdf", mimeType: "application/pdf" };
  }

  const uebernehmen = async (contactId: string, file: Awaited<ReturnType<typeof datei>>, issueDate = korrekturdatum) =>
    korrektur.adoptKorrekturVorStartFile(actor, { contactId, number: "SHOP-S-1042", issueDate, bezahlt: true }, file, startInHaben);

  /** Rückzahlung an den Kunden über das Bankkonto, der Korrektur zugeordnet */
  async function zurueckzahlen(invoiceId: string, amount: number, d = rueckzahlung) {
    const deutsch = `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(2, 4)}`;
    const purpose = `Erstattung SHOP-S-1042`;
    const euro = `-${Math.trunc(amount / 100)},${String(amount % 100).padStart(2, "0")}`;
    const csv =
      `"Girokonto";"${iban}"\n\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${deutsch}";"${deutsch}";"Gebucht";"Musterbetrieb Test";"Musterkunde GmbH";"${purpose}";"Überweisung";"DE02120300000000202051";"${euro}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `${d}.csv` }, null);
    const [transaction] = await sql`select id from bank_transactions where purpose = ${purpose}`;
    await bank.allocate(actor, { kind: "invoice", transactionId: transaction!.id, invoiceId, amount: -amount });
  }

  /** Salden ohne Bank und die erste Buchung auf den Privatkonten */
  async function salden(kontenrahmen: "SKR03" | "SKR04") {
    const k = ACCOUNTS[kontenrahmen];
    const ohne = new Set([k.bank, k.privatentnahmen, k.privateinlagen]);
    const rows = await sql`select account, sum(debit - credit)::int as saldo from journal_lines group by account having sum(debit - credit) <> 0 order by 1`;
    return Object.fromEntries(rows.filter((r) => !ohne.has(r.account)).map((r) => [r.account, r.saldo]));
  }

  /** Kennzahlen eines Monats, ohne Angabe Januar des laufenden Jahres */
  async function monat(jahr = year, month = 1) {
    const f = await vat.computeVatFigures({ year: jahr, month });
    expect.soft((await reports.vatAbgleich({ year: jahr, month })).zeilen.filter((z) => z.journal !== z.quelle)).toEqual([]);
    return { kz81: f.kz81, tax81: f.tax81, kz86: f.kz86, tax86: f.tax86, kz48: f.kz48 };
  }

  async function integrity() {
    expect((await reports.checkIntegrity(`${year + 1}-01-01`)).abgleich.abweichungen).toEqual([]);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
  }

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)(
    "%s, %s: bucht die Minderung, die Steuer mindert erst die Rückzahlung",
    async (kontenrahmen, versteuerung) => {
      const a = ACCOUNTS[kontenrahmen];
      const kunde = await firma({ kontenrahmen, versteuerung });
      const { id } = await uebernehmen(kunde, await datei());
      expect(
        await sql`select kind, status, corrects_id, external_source, reduction_rule, tax_treatment, net, tax, gross, service_date::text
      from invoices where id = ${id}`,
      ).toEqual([
        {
          kind: "korrektur",
          status: "final",
          corrects_id: null,
          external_source: "fremdsystem",
          reduction_rule: "rueckgewaehr",
          tax_treatment: "regulaer",
          net: -25_13,
          tax: -4_77,
          gross: -29_90,
          service_date: rechnungsdatum,
        },
      ]);
      // Die Forderung aus den alten Büchern ist bezahlt: Haben schuldet den Betrag, die Steuer wartet auf die Rückzahlung
      expect(await salden(kontenrahmen)).toEqual({
        [a.forderungen]: -29_90,
        [a.erloese[1900]]: 25_13,
        [a.ustNichtFaellig[1900]]: 4_77,
      });
      expect(await monat()).toMatchObject({ kz81: 0, tax81: 0 });

      await zurueckzahlen(id, 29_90);
      expect(await salden(kontenrahmen)).toEqual({ [a.erloese[1900]]: 25_13, [a.ust[1900]]: 4_77 });
      expect(await monat()).toMatchObject({ kz81: -25_13, tax81: -4_77, kz86: 0, kz48: 0 });
      await integrity();
    },
    60_000,
  );

  it("SKR04, Soll: Korrektur im Dezember, Rückzahlung im Januar: EÜR und Voranmeldung im Jahr der Rückzahlung (§ 11 Abs. 2 EStG)", async () => {
    const vorjahr = year - 1;
    const kunde = await firma({ kontenrahmen: "SKR04", versteuerung: "soll", startAm: `${vorjahr}-11-01` });
    const file = await datei({
      issueDate: `${vorjahr}-12-10`,
      leistung: [`${vorjahr}-10-01`, `${vorjahr}-10-15`],
      corrects: { number: "SHOP-1042", issueDate: `${vorjahr}-10-15` },
    });
    const { id } = await uebernehmen(kunde, file, `${vorjahr}-12-10`);
    await zurueckzahlen(id, 29_90, `${year}-01-05`);
    const zeilen = async (j: number) =>
      Object.fromEntries((await reports.euerForYear(j)).einnahmen.filter((z) => z.amount !== 0).map((z) => [z.key, z.amount]));
    expect(await zeilen(vorjahr)).toEqual({});
    expect(await zeilen(year)).toEqual({ einnahmenSteuerpflichtig: -25_13, vereinnahmteUst: -4_77 });
    expect(await monat(vorjahr, 12)).toMatchObject({ kz81: 0, tax81: 0 });
    expect(await monat(year, 1)).toMatchObject({ kz81: -25_13, tax81: -4_77 });
    await integrity();
  }, 60_000);

  it("SKR03, Soll: Teilkorrektur über zwei Steuersätze mindert je Satz", async () => {
    const a = ACCOUNTS.SKR03;
    const kunde = await firma({ kontenrahmen: "SKR03", versteuerung: "soll" });
    const { id } = await uebernehmen(
      kunde,
      await datei({ lines: [webdesign, { description: "Fachbuch", quantity: 1000, unit: "Stk.", unitPrice: 10_00, taxRate: 700 }] }),
    );
    await zurueckzahlen(id, 29_90 + 10_70);
    expect(await salden("SKR03")).toEqual({ [a.erloese[1900]]: 25_13, [a.erloese[700]]: 10_00, [a.ust[1900]]: 4_77, [a.ust[700]]: 70 });
    expect(await monat()).toMatchObject({ kz81: -25_13, tax81: -4_77, kz86: -10_00, tax86: -70 });
    await integrity();
  }, 60_000);

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)(
    "%s, %s: Rechnung aus der Zeit als Kleinunternehmer bleibt nach § 19, auch nach dem Wechsel",
    async (kontenrahmen, versteuerung) => {
      const a = ACCOUNTS[kontenrahmen];
      const kunde = await firma({ kontenrahmen, versteuerung, kleinunternehmerBis: true });
      const { id } = await uebernehmen(kunde, await datei({ kleinunternehmer: true, lines: [{ ...webdesign, unitPrice: 29_90, taxRate: 0 }] }));
      expect(await sql`select tax_treatment, tax from invoices where id = ${id}`).toEqual([{ tax_treatment: "kleinunternehmer", tax: 0 }]);
      await zurueckzahlen(id, 29_90);
      expect(await salden(kontenrahmen)).toEqual({ [a.erloeseSonder.kleinunternehmer]: 29_90 });
      // Die Leistung lag vor dem Wechsel: nichts in der Voranmeldung (Kz 48 nur für Zeiträume mit Voranmeldung, #2851)
      expect(await monat()).toEqual({ kz81: 0, tax81: 0, kz86: 0, tax86: 0, kz48: 0 });
      const euer = await reports.euerForYear(year);
      const zeile = (key: string) => euer.einnahmen.find((z) => z.key === key)?.amount ?? 0;
      expect({ ku: zeile("einnahmenKleinunternehmer"), steuerpflichtig: zeile("einnahmenSteuerpflichtig") }).toEqual({ ku: -29_90, steuerpflichtig: 0 });
      await integrity();
    },
    60_000,
  );

  it("§ 19 für eine Rechnung, deren Leistung nicht in der Zeit als Kleinunternehmer lag, lehnt Haben ab", async () => {
    const kunde = await firma({ kontenrahmen: "SKR03", versteuerung: "ist" });
    await expect(uebernehmen(kunde, await datei({ kleinunternehmer: true, lines: [{ ...webdesign, unitPrice: 29_90, taxRate: 0 }] }))).rejects.toThrow(
      /Noch nicht bereit/,
    );
    expect(await sql`select count(*)::int as n from invoices`).toEqual([{ n: 0 }]);
  }, 60_000);

  it("lehnt ab: noch nichts gebucht, Rechnung nach dem Start, Nummer schon da, nicht bezahlt", async () => {
    const ohneStart = await firma({ kontenrahmen: "SKR03", versteuerung: "ist", eroeffnung: false });
    await expect(uebernehmen(ohneStart, await datei())).rejects.toThrow(/noch nichts gebucht/);

    const kunde = await firma({ kontenrahmen: "SKR03", versteuerung: "ist" });
    await expect(uebernehmen(kunde, await datei({ corrects: { number: "SHOP-1042", issueDate: `${year}-01-02` } }))).rejects.toThrow(
      /nicht vor dem Start in Haben .*übernimm zuerst die Rechnung/,
    );
    await expect(
      korrektur.adoptKorrekturVorStartFile(
        actor,
        // @ts-expect-error unbezahlt legt Haben nur im Archiv ab
        { contactId: kunde, number: "SHOP-S-1042", issueDate: korrekturdatum, bezahlt: false },
        await datei(),
        startInHaben,
      ),
    ).rejects.toThrow();
    expect(await sql`select count(*)::int as n from invoices`).toEqual([{ n: 0 }]);

    await uebernehmen(kunde, await datei());
    await expect(uebernehmen(kunde, await datei())).rejects.toThrow(/SHOP-S-1042 gibt es in Haben schon/);
    await integrity();
  }, 60_000);

  it("Vorschlag beim Einlesen: erkennt die Korrektur zu einer Rechnung vor dem Start, über die REST-API nur als Hinweis", async () => {
    await firma({ kontenrahmen: "SKR04", versteuerung: "ist" });
    const formular = await foreign.foreignInvoiceProposal(await datei(), null, startInHaben);
    expect(formular).toMatchObject({ number: "SHOP-S-1042", issueDate: korrekturdatum, warnings: [], cancels: null });
    expect(formular.vorStart).toEqual({
      number: "SHOP-1042",
      issueDate: rechnungsdatum,
      start,
      behandlung: "regulaer",
      gross: -29_90,
      versteuerung: "ist",
      minderung: [{ rate: 1900, net: -25_13, tax: -4_77 }],
      problem: null,
    });
    // Rechnung nach dem Start: der Grund steht schon vor dem Klick da
    const danach = await foreign.foreignInvoiceProposal(await datei({ corrects: { number: "SHOP-1042", issueDate: `${year}-01-02` } }), null, startInHaben);
    expect(danach.vorStart?.problem).toMatch(/übernimm zuerst die Rechnung/);
    const api = await foreign.foreignInvoiceProposal(await datei());
    expect(api).toMatchObject({ cancels: null, vorStart: null, warnings: [expect.stringMatching(/Storno oder eine Korrektur zu SHOP-1042/)] });
  }, 60_000);

  it("im alten Programm nicht bezahlt: nur im Archiv, nicht gebucht, der Eintrag unter „Zu übernehmen“ ist erledigt", async () => {
    await firma({ kontenrahmen: "SKR03", versteuerung: "soll" });
    const file = await datei();
    const [eintrag] = await sql`insert into inbox_outgoing (sha256, filename, mime_type, size, sender, subject, herkunft)
      values ('test-sha', 'SHOP-S-1042.pdf', 'application/pdf', ${file.bytes.byteLength}, 'Shop', 'Korrektur', 'api') returning id`;
    const buchungen = await sql`select count(*)::int as n from journal_entries`;
    await archiv.archiveKorrekturVorStart(actor, { number: "SHOP-S-1042", issueDate: korrekturdatum }, file, eintrag!.id);
    expect(await sql`select kind, year, filename, note from archive_files`).toEqual([
      {
        kind: "sonstiges",
        year,
        filename: "SHOP-S-1042.pdf",
        note: expect.stringMatching(
          /SHOP-S-1042 vom 08\.01\..*Rechnung SHOP-1042 vom 18\.12\..*dort nicht bezahlt; in Haben nicht gebucht\. Die Minderung der Umsatzsteuer gehört in die Voranmeldung 01\/\d{4}/,
        ),
      },
    ]);
    expect(await sql`select status from inbox_outgoing`).toEqual([{ status: "verworfen" }]);
    expect(await sql`select count(*)::int as n from invoices`).toEqual([{ n: 0 }]);
    expect(await sql`select count(*)::int as n from journal_entries`).toEqual(buchungen);
    // Was beim Übernehmen abgelehnt wird, legt Haben auch nicht ab
    await expect(
      archiv.archiveKorrekturVorStart(
        actor,
        { number: "SHOP-S-1042", issueDate: korrekturdatum },
        await datei({ corrects: { number: "SHOP-1042", issueDate: `${year}-01-02` } }),
        null,
      ),
    ).rejects.toThrow(/übernimm zuerst die Rechnung/);
    await integrity();
  }, 60_000);
});
