import { ACCOUNTS, ASSET_ACCOUNTS, istDatevSteuerkonto, type Kontenrahmen, type TaxCode } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Regelbesteuerung ab, ohne dass es in Haben je einen Kleinunternehmer gab (#3540): Ab dem Tag ändert sich nichts und nichts
 * sperrt. Davor sperrt nur, was als Kleinunternehmer anders aussähe: gesendete Voranmeldung, festgeschriebene Rechnung mit
 * Umsatzsteuer, Buchung mit Steuerzeile oder auf einem Erlöskonto (§ 19 Abs. 1 und 3 UStG).
 */
describe.skipIf(!testDatabaseUrl)("Regelbesteuerung ab ohne früheren Kleinunternehmer (Postgres, #3540)", () => {
  let sql: postgres.Sql;
  let company: typeof import("../stammdaten/company.ts");
  let verlauf: typeof import("../stammdaten/kleinunternehmer-verlauf.ts");
  let guard: typeof import("./settings-guard.ts");
  let reports: typeof import("./reports.ts");
  let fristen: typeof import("../finanzamt/fristen.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let annual: typeof import("../jahreserklaerung/annual.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let documents: typeof import("../belege/documents.ts");
  let storno: typeof import("../belege/cancellation.ts");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const year = Number(today.slice(0, 4));
  const vj = year - 1;
  const januar = `${year}-01-01`;
  const actor = "test:regelbesteuerung-ab-ohne-ku";
  const KONTEN = {
    SKR03: { bank: "1200", aufwand: "4930", vorsteuer: "1576", ust: "1776", erloese: "8400" },
    SKR04: { bank: "1800", aufwand: "6815", vorsteuer: "1406", ust: "3806", erloese: "4400" },
  } as const;
  const VARIANTEN = [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const;

  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("../stammdaten/company.ts");
    verlauf = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    guard = await import("./settings-guard.ts");
    reports = await import("./reports.ts");
    fristen = await import("../finanzamt/fristen.ts");
    vat = await import("../umsatzsteuer/index.ts");
    annual = await import("../jahreserklaerung/annual.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    documents = await import("../belege/documents.ts");
    storno = await import("../belege/cancellation.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts,
      document_amounts, document_splits, documents,
      vat_return_submissions, vat_returns, annual_submissions, vat_frequencies, einrichtung, company, seals, audit_log, audit_chain cascade`;
  });

  type Zeile = readonly [account: string, debit: number, credit: number, taxCode: TaxCode | null];

  async function buchen(date: string, kontenrahmen: Kontenrahmen, zeilen: readonly Zeile[]) {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      const [entry] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values (${date}, 'Buchung Test', 'manuell', gen_random_uuid(), ${kontenrahmen}) returning id`;
      for (const [account, debit, credit, taxCode] of zeilen) {
        await tx`insert into journal_lines (entry_id, account, debit, credit, tax_code) values (${entry!.id}, ${account}, ${debit}, ${credit}, ${taxCode})`;
      }
      await tx`update journal_entries set locked_at = now() where id = ${entry!.id}`;
    });
  }

  /** Beleg ohne Vorsteuer, ohne Steuerschlüssel oder mit „keineVSt“: sieht als Kleinunternehmer genauso aus */
  const ohneSteuer = (date: string, kr: Kontenrahmen, taxCode: TaxCode | null = null) =>
    buchen(date, kr, [
      [KONTEN[kr].aufwand, 11_900, 0, taxCode],
      [KONTEN[kr].bank, 0, 11_900, null],
    ]);
  const mitVorsteuer = (date: string, kr: Kontenrahmen) =>
    buchen(date, kr, [
      [KONTEN[kr].aufwand, 10_000, 0, "VSt19"],
      [KONTEN[kr].vorsteuer, 1_900, 0, "VSt19"],
      [KONTEN[kr].bank, 0, 11_900, null],
    ]);
  const mitUmsatz = (date: string, kr: Kontenrahmen) =>
    buchen(date, kr, [
      [KONTEN[kr].bank, 11_900, 0, null],
      [KONTEN[kr].erloese, 0, 10_000, "USt19"],
      [KONTEN[kr].ust, 0, 1_900, "USt19"],
    ]);

  async function regelbesteuert(kontenrahmen: Kontenrahmen = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    const initial = await company.loadCompany();
    const input = company.companySchema.parse({ ...initial, name: "Musterbetrieb Test", kleinunternehmer: false, kontenrahmen, versteuerung });
    await guard.saveCompany(actor, input, today);
    return input;
  }

  async function speichern(regelbesteuerungAb: string) {
    const input = company.companySchema.parse(await company.loadCompany());
    await guard.saveCompany(actor, { ...input, regelbesteuerungAb }, today);
  }

  const ohneApp = (set: string) =>
    sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx.unsafe(`update company set ${set} where id = 1`);
    });

  async function voranmeldungGesendet(jahr: number, month: number) {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`insert into vat_returns (year, month, status, sent_at, locked_at) values (${jahr}, ${month}, 'sent', now(), now())`;
    });
  }

  /** Festgeschriebene Rechnung von Januar über eine Leistung im Vorjahr, Positionen als [Netto in Cent, Satz] */
  async function rechnungUeberVorjahr(positionen: readonly (readonly [number, 0 | 700 | 1900])[]) {
    await sql`update company set strasse = 'Musterweg 1', plz = '93047', ort = 'Regensburg', email = 'info@example.test',
      steuernummer = '198/113/10010', iban = 'DE89370400440532013000' where id = 1`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Nordwerk Test GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "rechnung@example.test",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const draft = await invoices.createDraft(actor, {
      contactId: contact.id,
      issueDate: januar,
      serviceFrom: `${vj}-12-20`,
      serviceTo: `${vj}-12-20`,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: "regulaer",
      lines: positionen.map(([unitPrice, taxRate]) => ({ description: "Leistung", quantity: 1000, unit: "Psch." as const, unitPrice, taxRate })),
    });
    await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand, { nullsatz: true });
  }

  it.each(VARIANTEN)("Beispiel aus dem Issue: speicherbar, keine Umsatzsteuer für das Vorjahr, das laufende Jahr bleibt (%s, %s)", async (kr, versteuerung) => {
    await regelbesteuert(kr, versteuerung);
    await ohneSteuer(`${vj}-12-20`, kr);
    await mitVorsteuer(januar, kr);
    await mitUmsatz(januar, kr);
    await voranmeldungGesendet(year, 1);
    const vorher = { euer: await reports.euerForYear(year), januar: await vat.computeVatFigures({ year, month: 1 }) };
    const erklaerungVorher = (await annual.annualOverview(year, today)).ust.figures;

    await speichern(januar);

    const ids = (await fristen.listFristen(today)).map((f) => f.id);
    expect(ids).not.toContain(`ust-${vj}`);
    expect(ids).not.toContain(`ustva-${vj}-12`);
    expect(ids).toContain(`euer-${vj}`);
    const erklaerung = (await annual.annualOverview(vj, today)).ust;
    expect(erklaerung.geschuldet).toBe(false);
    // Nichts abzugeben: Der Weg zur Nullerklärung über das ELSTER-Portal wäre falsch
    expect(erklaerung.issues.filter((i) => /Nullerklärung/.test(i.text))).toEqual([]);
    expect(await reports.euerForYear(year)).toEqual(vorher.euer);
    expect(await vat.computeVatFigures({ year, month: 1 })).toEqual(vorher.januar);
    expect((await annual.annualOverview(year, today)).ust.figures).toEqual(erklaerungVorher);
  });

  it.each(VARIANTEN)("„keineVSt“ vor dem Tag sperrt nicht, in App und Datenbank (%s, %s)", async (kr, versteuerung) => {
    await regelbesteuert(kr, versteuerung);
    await ohneSteuer(`${vj}-12-20`, kr, "keineVSt");
    await speichern(januar);
    expect(await verlauf.kleinunternehmerForMonth(vj, 12)).toBe(true);
  });

  const SPERREN: readonly [string, string, (kr: Kontenrahmen) => Promise<unknown>][] = [
    ["Vorsteuer", "eine Buchung mit Steuer oder auf einem Erlöskonto", (kr) => mitVorsteuer(`${vj}-12-20`, kr)],
    ["Umsatz", "eine Buchung mit Steuer oder auf einem Erlöskonto", (kr) => mitUmsatz(`${vj}-12-20`, kr)],
    [
      "Steuerkonto ohne Steuerschlüssel",
      "eine Buchung mit Steuer oder auf einem Erlöskonto",
      (kr) =>
        buchen(`${vj}-12-20`, kr, [
          [KONTEN[kr].vorsteuer, 1_900, 0, null],
          [KONTEN[kr].bank, 0, 1_900, null],
        ]),
    ],
    [
      "Erlöskonto ohne Steuerschlüssel",
      "eine Buchung mit Steuer oder auf einem Erlöskonto",
      (kr) =>
        buchen(`${vj}-12-20`, kr, [
          [KONTEN[kr].bank, 1_000, 0, null],
          [ACCOUNTS[kr].erloese[0], 0, 1_000, null],
        ]),
    ],
    ["gesendete Voranmeldung", "eine gesendete Voranmeldung", () => voranmeldungGesendet(vj, 12)],
  ];

  it.each(VARIANTEN.flatMap((v) => SPERREN.map((s) => [...v, ...s] as const)))(
    "sperrt vor dem Tag (%s, %s): %s",
    async (kr, versteuerung, _name, grund, anlegen) => {
      await regelbesteuert(kr, versteuerung);
      await anlegen(kr);
      await expect(speichern(januar)).rejects.toThrow(
        `am ${grund.startsWith("eine gesendete") ? "31" : "20"}.12.${vj} ist darunter schon ${grund} festgehalten`,
      );
      await expect(ohneApp(`regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("darunter ist schon");
      expect((await company.loadCompany()).regelbesteuerungAb).toBeNull();
    },
  );

  it.each(VARIANTEN)("eine Rechnung mit Umsatzsteuer über eine Leistung vor dem Tag sperrt, auch später gestellt (%s, %s)", async (kr, versteuerung) => {
    await regelbesteuert(kr, versteuerung);
    await rechnungUeberVorjahr([[10_000, 1900]]);
    await expect(speichern(januar)).rejects.toThrow("eine festgeschriebene Rechnung mit Umsatzsteuer");
    await expect(ohneApp(`regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("darunter ist schon");
  });

  // Unter Ist bucht die offene Rechnung nichts, nur die Rechnung selbst kann sperren. 133 € zu 19 % und −133 € zu 7 %
  // ergeben in der Summe 0 € Steuer, ausgewiesen ist sie trotzdem je Satz (§ 14 Abs. 4 Nr. 8 UStG)
  it.each(["SKR03", "SKR04"] as const)("sperrt auch, wenn sich die Steuer je Satz zu 0 aufhebt (%s, ist)", async (kr) => {
    await regelbesteuert(kr, "ist");
    await rechnungUeberVorjahr([
      [70_000, 1900],
      [-190_000, 700],
      [200_000, 0],
    ]);
    await expect(speichern(januar)).rejects.toThrow("eine festgeschriebene Rechnung mit Umsatzsteuer");
    await expect(ohneApp(`regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("darunter ist schon");
  });

  // Den Vorsteuerabzug entscheidet der Stand beim Bezug der Leistung, nicht das Rechnungsdatum (§ 15 Abs. 1 Satz 1 Nr. 1
  // UStG, Abschn. 15.1 Abs. 5 UStAE, wie kleinunternehmerBeimBezug): Für die Dezemberleistung gäbe es als Kleinunternehmer
  // keine Vorsteuer, der gebuchte Abzug im Januar sähe also anders aus.
  it.each(VARIANTEN)("Vorsteuer aus einer Leistung vor dem Tag sperrt, auch mit Rechnung danach (%s, %s)", async (kr, versteuerung) => {
    await regelbesteuert(kr, versteuerung);
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), filename: "beleg.jpg" });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Lieferant",
        supplierUstId: "",
        invoiceNumber: "R1",
        documentDate: januar,
        serviceFrom: `${vj}-12-01`,
        serviceTo: `${vj}-12-31`,
        dueDate: null,
        category: "edv",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
        privateShare: 0,
        reverseCharge: null,
      }),
    );
    await documents.bookDocument(actor, id);
    expect((await vat.computeVatFigures({ year, month: 1 })).kz66).toBe(1_900);
    await expect(speichern(januar)).rejects.toThrow("festgehalten");
    await expect(ohneApp(`regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("darunter ist schon");
    // Storniert zieht er keine Vorsteuer mehr
    await storno.cancelDocument(actor, id, { reason: "Falsch erfasst", allocationIds: [] }, today);
    await speichern(januar);
  });

  it.each(VARIANTEN)("nach vorn und zurück verschieben prüft nur die Tage, deren Stand sich ändert (%s, %s)", async (kr, versteuerung) => {
    await regelbesteuert(kr, versteuerung);
    await speichern(`${vj}-06-01`);
    await ohneSteuer(`${vj}-07-10`, kr);
    await mitVorsteuer(`${vj}-09-10`, kr);
    // Juni bis August werden Kleinunternehmerzeit: Dort steht nur der Beleg ohne Steuer
    await speichern(`${vj}-09-01`);
    // Juli bis August werden wieder Regelbesteuerung: Als Kleinunternehmer Festgehaltenes sperrt, auch ohne Steuer
    await expect(speichern(`${vj}-07-01`)).rejects.toThrow("lässt sich deshalb nicht mehr nach vorn verschieben");
    await expect(ohneApp(`regelbesteuerung_ab = '${vj}-07-01'`)).rejects.toThrow("schon gebucht");
    // Oktober machte die Vorsteuer vom September zur Kleinunternehmerzeit
    await expect(speichern(`${vj}-10-01`)).rejects.toThrow("eine Buchung mit Steuer");
    await expect(ohneApp(`regelbesteuerung_ab = '${vj}-10-01'`)).rejects.toThrow("darunter ist schon");
    await speichern(`${vj}-08-01`);
  });

  it("nach Löschen und Neuanlegen ohne Tag zählt der gespeicherte Verlauf (Datenbank)", async () => {
    await regelbesteuert();
    await speichern(`${vj}-06-01`);
    // Liegt in der Kleinunternehmerzeit, die ein früherer Tag zur Regelbesteuerung machte
    await voranmeldungGesendet(vj, 4);
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`create temp table firma on commit drop as select * from company`;
      await tx`update firma set regelbesteuerung_ab = null`;
      await tx`delete from company where id = 1`;
      await tx`insert into company select * from firma`;
    });
    await expect(ohneApp(`regelbesteuerung_ab = '${vj}-04-01'`)).rejects.toThrow("schon gebucht");
  });

  it.each(["SKR03", "SKR04"] as const)("die Datenbank kennt dieselben Steuer- und Erlöskonten wie der Kern (%s)", async (kr) => {
    const assets = ASSET_ACCOUNTS[kr];
    const erloese = new Set<string>(
      [
        ...Object.values(ACCOUNTS[kr].erloese),
        ACCOUNTS[kr].erloeseNullsatz,
        ...Object.values(ACCOUNTS[kr].erloeseSonder),
        ...Object.values(assets.verkauf),
        ...Object.values(assets.verkaufVerlust),
        ...Object.values(assets.entnahme),
      ].map(String),
    );
    const klasse = kr === "SKR03" ? "8" : "4";
    const rows = await sql<{ konto: string; db: boolean }[]>`
      select lpad(n::text, 4, '0') as konto, haben_buchungszeile_steuerlich(${kr}, lpad(n::text, 4, '0'), null) as db
      from generate_series(0, 9999) n`;
    for (const { konto, db } of rows) {
      const erwartet = istDatevSteuerkonto(kr, konto) || konto.startsWith(klasse) || erloese.has(konto);
      expect({ konto, db }).toEqual({ konto, db: erwartet });
    }
    for (const konto of erloese) expect(rows.find((r) => r.konto === konto)?.db).toBe(true);
  });

  /** Beleg vom 10. August über eine Leistung vom 20. Juni, gebucht */
  async function belegGebucht(nr: number, felder: Record<string, unknown> = {}) {
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 35, 40 + nr]),
      filename: `vorn-${nr}.jpg`,
    });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        ...{ supplierName: "Lieferant GmbH", supplierUstId: "", invoiceNumber: `V-${nr}`, dueDate: null, note: "" },
        ...{ documentDate: `${vj}-08-10`, serviceFrom: `${vj}-06-20`, serviceTo: `${vj}-06-20`, category: "software", payment: "bank" },
        ...{ reverseCharge: null, amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }], ...felder },
      }),
    );
    await documents.bookDocument(actor, id);
    expect((await documents.getDocument(id))!.document.vorsteuerAbzug).toBe(false);
    return id;
  }

  // Gebucht als Kleinunternehmer am Tag der Leistung (UStAE 15.1 Abs. 5): Nach vorn verschoben fehlte ihm die Vorsteuer.
  // Ohne Steuer, über eine Leistung außerhalb der Zeit oder storniert ändert sich an ihm nichts
  it("nach vorn verschieben sperrt ein später gebuchter Beleg ohne Vorsteuer über eine Leistung in dieser Zeit, sonst keiner", async () => {
    await regelbesteuert();
    await speichern(`${vj}-07-01`);
    await belegGebucht(1, { amounts: [{ taxRate: 0, net: 10_000, tax: 0 }] });
    await belegGebucht(2, { serviceFrom: `${vj}-05-20`, serviceTo: `${vj}-05-31` });
    await belegGebucht(3, { serviceFrom: `${vj}-07-01`, serviceTo: `${vj}-07-01`, vorsteuerAnteil: 0 });
    const id = await belegGebucht(4);
    await expect(speichern(`${vj}-06-01`)).rejects.toThrow(/20\.06\.\d{4} .* ein gebuchter Beleg ohne Vorsteuer .* nicht mehr nach vorn verschieben/);
    await storno.cancelDocument(actor, id, { reason: "Falsch erfasst", allocationIds: [] }, today);
    await speichern(`${vj}-06-01`);
  });
});
