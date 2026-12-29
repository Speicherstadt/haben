import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

const grenze = vi.hoisted(() => ({ aus: false }));
vi.mock("../../../lib/jahre.ts", async (original) => {
  const jahre = await original<typeof import("../../../lib/jahre.ts")>();
  return { ...jahre, jahrFehler: (tag: string) => (grenze.aus ? null : jahre.jahrFehler(tag)) };
});

/** Bucht wie eine frühere Version, die jedes Jahr annahm */
async function wieFrueher<T>(buchen: () => Promise<T>): Promise<T> {
  grenze.aus = true;
  try {
    return await buchen();
  } finally {
    grenze.aus = false;
  }
}

/*
 * Rechnungen mit vertipptem Jahr aufheben: 1.000 € netto, 190 € Umsatzsteuer, Leistung am 12.11.1026 oder 12.11.2206 statt
 * 2026. Was nie in einer Voranmeldung stand, mindert auch keine; was darin stand, behält seinen Tag.
 */

const ACTOR = "test-user";
const HEUTE = "2026-12-05";
const FALSCH = "1026-11-12";
const ZUKUNFT = "2206-11-12";
const RICHTIG = "2026-11-12";
const BRUTTO = 119_000;
const FAELLE = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) =>
  (["ist", "soll"] as const).flatMap((versteuerung) =>
    (["einzelunternehmen", "gmbh"] as const).map((rechtsform) => [kontenrahmen, versteuerung, rechtsform] as const),
  ),
);
const ALLGEMEIN = [
  ["SKR03", "ist"],
  ["SKR03", "soll"],
  ["SKR04", "ist"],
  ["SKR04", "soll"],
] as const;

describe.skipIf(!testDatabaseUrl)("Rechnungen mit vertipptem Jahr aufheben (Postgres)", () => {
  let sql: postgres.Sql;
  let auswertungen: typeof import("./index.ts");
  let opos: typeof import("./opos-abgleich.ts");
  let bank: typeof import("../bank/index.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");
  let zm: typeof import("../umsatzsteuer/zm.ts");
  let zeitraum: typeof import("../umsatzsteuer/zeitraum.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    auswertungen = await import("./index.ts");
    opos = await import("./opos-abgleich.ts");
    bank = await import("../bank/index.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    invoices = await import("../rechnungen/index.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
    zm = await import("../umsatzsteuer/zm.ts");
    zeitraum = await import("../umsatzsteuer/zeitraum.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", rechtsform: "einzelunternehmen" | "gmbh" = "einzelunternehmen") {
    await leeren(
      sql,
    )`truncate document_cancellations, vat_returns, vat_frequencies, annual_submissions, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, cash_entries, journal_lines, journal_entries, document_amounts, documents, invoice_lines, invoices, invoice_number_counters,
      contact_versions, contacts, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010', 'DE136695976', 'BY',
              'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, ${rechtsform})`;
  }

  type Behandlung = "regulaer" | "reverse_charge" | "steuerfrei";
  type Entwurf = Partial<Parameters<typeof import("../rechnungen/index.ts").createDraft>[1]>;
  async function rechnung(datum: string, leistung: string | null, behandlung: Behandlung = "regulaer", felder: Entwurf = {}) {
    const eu = behandlung === "reverse_charge";
    const contact = await contacts.createContact(ACTOR, {
      kundennummer: "",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: eu ? "1010" : "20457",
      ort: eu ? "Wien" : "Hamburg",
      land: eu ? "AT" : "DE",
      email: "a@b.example",
      ustId: eu ? "ATU12345675" : "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const { id } = await invoices.createDraft(ACTOR, {
      contactId: contact.id,
      issueDate: datum,
      serviceFrom: leistung,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: behandlung,
      exemptionReason: behandlung === "steuerfrei" ? "§ 4 Nr. 21 UStG" : "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: behandlung === "regulaer" ? 1900 : 0 }],
      ...felder,
    });
    return (await invoices.finalizeInvoice(ACTOR, id, kleinunternehmerStand, { nullsatz: true })).id;
  }
  const alteRechnung = (datum: string, leistung: string | null, behandlung?: Behandlung) => wieFrueher(() => rechnung(datum, leistung, behandlung));
  /** Anzahlung vom 05.10.2026 über 1.000 € netto und ihre Schlussrechnung über 3.000 € mit dieser Leistung */
  async function schlusskette(leistung: string, buchen: typeof wieFrueher = wieFrueher) {
    const anzahlung = await rechnung("2026-10-05", null, "regulaer", { variant: "abschlag", advanceType: "anzahlung" });
    const [{ contact_id: contactId }] = (await sql`select contact_id from invoices where id = ${anzahlung}`) as unknown as [{ contact_id: string }];
    const lines = [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: 300_000, taxRate: 1900 as const }];
    const schluss = await buchen(() => rechnung(RICHTIG, leistung, "regulaer", { contactId, variant: "schluss", deducts: [anzahlung], lines }));
    return { anzahlung, schluss };
  }
  const stornieren = async (id: string) => (await invoices.cancelInvoice(ACTOR, id, HEUTE)).id;
  const bar = (invoiceId: string, date: string, amount: number) => bank.createCashInvoiceEntry(ACTOR, { invoiceId, date, amount }, HEUTE);

  /** Zahlung (positiv) oder Rückzahlung auf dem Bankkonto, zugeordnet im Bankabgleich */
  async function zahlen(invoiceId: string, datum: string, betrag: number) {
    const [konto] = await sql`insert into bank_accounts (name, iban, purpose) values ('Geschäftskonto', 'DE89370400440532013000', 'geschaeft') returning id`;
    const [imp] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto!.id}, 'konto.csv', ${"a".repeat(64)}, 'swan', 1, 0) returning id`;
    const [umsatz] = await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, dedup_hash)
      values (${konto!.id}, ${imp!.id}, ${datum}, ${betrag}, 'Nordwerk Software GmbH', 'rueckzahlung') returning id`;
    await bank.allocate(ACTOR, { kind: "invoice", transactionId: umsatz!.id as string, invoiceId, amount: betrag });
  }
  const erstatten = (invoiceId: string, datum: string) => zahlen(invoiceId, datum, -BRUTTO);

  /** Umsatzsteuer in Cent und Summe der Quellen darunter, je Monat */
  async function monat(month: number) {
    const f = await umsatzsteuer.computeVatFigures({ year: 2026, month });
    return { kz21: f.kz21, kz48: f.kz48, kz81: f.kz81, quellen: f.revenue.reduce((summe, r) => summe + r.base, 0) };
  }
  const steuer = async () => ({ november: (await monat(11)).kz81, dezember: (await monat(12)).kz81, jahr: await zeitraum.yearTax(2026) });
  /** Voranmeldung, Journal und offene Posten stimmen überein; die Stichtage stehen für die 12.000 Monate seit 1026 */
  async function stimmig() {
    for (const month of [11, 12]) expect((await auswertungen.vatAbgleich({ year: 2026, month })).zeilen.filter((z) => z.journal !== z.quelle)).toEqual([]);
    for (const stichtag of ["1026-10-31", "1026-11-30", "2025-12-31", "2026-11-30", "2026-12-31"]) {
      expect((await opos.oposAbgleich(stichtag)).zeilen.filter((z) => z.journal !== z.quelle)).toEqual([]);
    }
  }
  const KEINE = { november: 0, dezember: 0, jahr: 0 };
  /** Salden je Konto über alle Buchungen eines Jahres, ohne ausgeglichene */
  const salden = async (jahr: number) =>
    Object.fromEntries(
      (
        await sql`select l.account, sum(l.debit - l.credit)::int as saldo from journal_lines l join journal_entries e on e.id = l.entry_id
          where extract(year from e.date) = ${jahr} group by l.account having sum(l.debit - l.credit) <> 0 order by l.account`
      ).map((r) => [r.account, r.saldo]),
    );

  describe("Leistung im Jahr 1026", () => {
    it.each(FAELLE)(
      "unbezahlt storniert: 2026 bleibt unberührt, die neue Rechnung zählt ganz (%s, %s, %s)",
      async (kontenrahmen, versteuerung, rechtsform) => {
        await firma(kontenrahmen, versteuerung, rechtsform);
        const alt = await alteRechnung(FALSCH, FALSCH);
        await stornieren(alt);
        expect(await steuer()).toEqual(KEINE);
        expect(await salden(2026)).toEqual({});
        expect(await salden(1026)).toEqual({});
        expect((await monat(12)).quellen).toBe(0);
        await stimmig();
        await bar(await rechnung(RICHTIG, RICHTIG), RICHTIG, BRUTTO);
        expect(await steuer()).toEqual({ november: 100_000, dezember: 0, jahr: 19_000 });
      },
      60_000,
    );

    it.each(FAELLE)(
      "Korrektur über die Hälfte und danach Storno: 2026 bleibt unberührt (%s, %s, %s)",
      async (kontenrahmen, versteuerung, rechtsform) => {
        await firma(kontenrahmen, versteuerung, rechtsform);
        const alt = await alteRechnung(FALSCH, FALSCH);
        const { id } = await invoices.createCorrection(ACTOR, alt, HEUTE);
        await sql`update invoice_lines set quantity = quantity / 2 where invoice_id = ${id}`;
        await invoices.finalizeInvoice(ACTOR, id, kleinunternehmerStand, { nullsatz: true });
        expect(await steuer()).toEqual(KEINE);
        await stornieren(alt);
        expect(await steuer()).toEqual(KEINE);
        expect([await salden(1026), await salden(2026)]).toEqual([{}, {}]);
        await stimmig();
      },
      60_000,
    );

    it.each(FAELLE)(
      "bezahlt, storniert, erstattet (%s, %s, %s): bei Ist an den Tagen des Geldes, bei Soll nie in 2026",
      async (kontenrahmen, versteuerung, rechtsform) => {
        await firma(kontenrahmen, versteuerung, rechtsform);
        const alt = await alteRechnung(FALSCH, FALSCH);
        await bar(alt, "2026-11-20", BRUTTO);
        const bezahlt = versteuerung === "ist" ? { november: 100_000, dezember: 0, jahr: 19_000 } : KEINE;
        expect(await steuer()).toEqual(bezahlt);
        const storno = await stornieren(alt);
        // § 17 Abs. 2 Nr. 3 UStG: Vereinnahmte Steuer mindert erst die Rückzahlung
        expect(await steuer()).toEqual(bezahlt);
        await erstatten(storno, HEUTE);
        expect(await steuer()).toEqual(versteuerung === "ist" ? { november: 100_000, dezember: -100_000, jahr: 0 } : KEINE);
        expect([await salden(1026), await salden(2026)].flatMap((s) => Object.values(s).map(Number)).reduce((a, b) => a + b, 0)).toBe(0);
        await stimmig();
      },
      60_000,
    );
  });

  describe("Leistung im Jahr 2206, Rechnung von 2026", () => {
    it.each(FAELLE)(
      "lässt sich stornieren (%s, %s, %s)",
      async (kontenrahmen, versteuerung, rechtsform) => {
        await firma(kontenrahmen, versteuerung, rechtsform);
        const alt = await alteRechnung(RICHTIG, ZUKUNFT);
        await stornieren(alt);
        expect(await steuer()).toEqual(KEINE);
        expect([await salden(2026), await salden(2206)]).toEqual([{}, {}]);
        await stimmig();
      },
      60_000,
    );

    it.each(FAELLE)(
      "nimmt Zahlung und Storno danach an, die Steuer steht am Tag des Geldes (%s, %s, %s)",
      async (kontenrahmen, versteuerung, rechtsform) => {
        await firma(kontenrahmen, versteuerung, rechtsform);
        const alt = await alteRechnung(RICHTIG, ZUKUNFT);
        await bar(alt, "2026-11-20", BRUTTO);
        const bezahlt = { november: 100_000, dezember: 0, jahr: 19_000 };
        expect(await steuer()).toEqual(bezahlt);
        const storno = await stornieren(alt);
        expect(await steuer()).toEqual(bezahlt);
        await erstatten(storno, HEUTE);
        expect(await steuer()).toEqual({ november: 100_000, dezember: -100_000, jahr: 0 });
        await stimmig();
      },
      60_000,
    );
  });

  it.each(FAELLE)(
    "Leistung 2206, Zahlung wieder gelöst: Die Steuer verlässt 2026 (%s, %s, %s)",
    async (kontenrahmen, versteuerung, rechtsform) => {
      await firma(kontenrahmen, versteuerung, rechtsform);
      const alt = await alteRechnung(RICHTIG, ZUKUNFT);
      await zahlen(alt, "2026-11-20", BRUTTO);
      const [zuordnung] = await sql`select id from allocations where reverses_id is null`;
      await bank.reverseAllocation(ACTOR, zuordnung!.id as string, HEUTE);
      expect(await steuer()).toEqual({ november: 100_000, dezember: -100_000, jahr: 0 });
      await stimmig();
    },
    60_000,
  );

  it.each(ALLGEMEIN)(
    "Schlussrechnung und danach Anzahlung storniert: offene Posten wie im Journal (%s, %s)",
    async (kontenrahmen, versteuerung) => {
      await firma(kontenrahmen, versteuerung, "gmbh");
      const { anzahlung, schluss } = await schlusskette(FALSCH);
      await stornieren(schluss);
      await stimmig();
      await stornieren(anzahlung);
      await stimmig();
    },
    60_000,
  );

  it.each([
    ["soll", "einzelunternehmen"],
    ["soll", "gmbh"],
    ["ist", "gmbh"],
  ] as const)("eine neue Schlussrechnung mit Leistung 1026 lehnt Haben ab, auch zu einer Anzahlung (%s, %s)", async (versteuerung, rechtsform) => {
    await firma("SKR03", versteuerung, rechtsform);
    await expect(schlusskette(FALSCH, (buchen) => buchen())).rejects.toThrow("01.01.2000");
  });

  it.each([
    [FALSCH, null],
    [RICHTIG, FALSCH],
    [RICHTIG, ZUKUNFT],
  ])("keine Ersatzrechnung für eine Rechnung vom %s mit Leistung %s: Sie buchte die Steuer nicht nach", async (datum, leistung) => {
    await firma("SKR03", "soll");
    const alt = await alteRechnung(datum, leistung);
    await stornieren(alt);
    await expect(invoices.copyInvoice(ACTOR, alt, HEUTE, { replacement: true })).rejects.toThrow("Kopiere die Rechnung, statt sie zu ersetzen");
    expect((await invoices.copyInvoice(ACTOR, alt, HEUTE)).replacesInvoiceId).toBeNull();
  });

  describe("Quellen, Zusammenfassende Meldung und Kennzahlen stimmen überein", () => {
    it.each(ALLGEMEIN)(
      "Reverse Charge: nach Storno und Neuerfassung melden Kz 21 und ZM 1.000 € (%s, %s)",
      async (kontenrahmen, versteuerung) => {
        await firma(kontenrahmen, versteuerung);
        await stornieren(await alteRechnung(FALSCH, null, "reverse_charge"));
        expect(await monat(12)).toMatchObject({ kz21: 0, quellen: 0 });
        await rechnung("2026-12-04", null, "reverse_charge");
        expect(await monat(12)).toMatchObject({ kz21: 100_000, quellen: 100_000 });
        expect((await zm.zmOverview({ year: 2026, month: 44 })).zeilen).toMatchObject([{ ustId: "ATU12345675" }]);
        await stimmig();
      },
      60_000,
    );

    it.each(ALLGEMEIN)(
      "schon früher am Tag des Stornos gebucht: Die Quellen folgen dem Journal (%s, %s)",
      async (kontenrahmen, versteuerung) => {
        await firma(kontenrahmen, versteuerung);
        const alt = await alteRechnung(FALSCH, null, "reverse_charge");
        await wieFrueher(() => stornieren(alt));
        expect(await monat(12)).toMatchObject({ kz21: -100_000, quellen: -100_000 });
        const mitLeistung = await alteRechnung(FALSCH, FALSCH);
        await wieFrueher(() => stornieren(mitLeistung));
        const { kz81, quellen } = await monat(12);
        expect(kz81).toBe(versteuerung === "soll" ? -100_000 : 0);
        expect(quellen).toBe(kz81 - 100_000);
      },
      60_000,
    );

    it.each(ALLGEMEIN)(
      "19 % ohne Leistungsdatum und steuerfrei: das Storno mindert keine Kennzahl von 2026 (%s, %s)",
      async (kontenrahmen, versteuerung) => {
        await firma(kontenrahmen, versteuerung);
        await stornieren(await alteRechnung(FALSCH, null));
        await stornieren(await alteRechnung(FALSCH, FALSCH, "steuerfrei"));
        await stornieren(await alteRechnung(RICHTIG, FALSCH, "steuerfrei"));
        expect(await monat(12)).toEqual({ kz21: 0, kz48: 0, kz81: 0, quellen: 0 });
        await stimmig();
      },
      60_000,
    );
  });

  describe("Wechsel des Kontenrahmens nach der Rechnung", () => {
    it.each([null, FALSCH])("Soll: Das Storno wird mit Begründung abgelehnt, nichts ändert sich (Leistung %s)", async (leistung) => {
      await firma("SKR03", "soll");
      const alt = await alteRechnung(FALSCH, leistung);
      await sql`update company set kontenrahmen = 'SKR04'`;
      const vorher = await sql`select id from journal_entries`;
      await expect(stornieren(alt)).rejects.toThrow(/vertippten Tag 12\.11\.1026.*Kontenrahmen SKR03/);
      expect(await sql`select id from journal_entries`).toEqual(vorher);
      expect(await sql`select id from invoices where kind = 'storno'`).toHaveLength(0);
    });

    it.each([null, FALSCH])("Ist: Das Storno geht wie bisher am heutigen Tag, ohne Steuer (Leistung %s)", async (leistung) => {
      await firma("SKR03", "ist");
      const alt = await alteRechnung(FALSCH, leistung);
      await sql`update company set kontenrahmen = 'SKR04'`;
      const storno = await stornieren(alt);
      expect(await sql`select date::text from journal_entries where source_id = ${storno}`).toEqual([{ date: HEUTE }]);
      expect(await steuer()).toEqual(KEINE);
    });
  });

  it.each([
    ["SKR03", "1200"],
    ["SKR04", "1800"],
  ] as const)("Eröffnung: erst wenn die Buchung von 1026 aufgehoben ist (%s)", async (kontenrahmen, konto) => {
    await firma(kontenrahmen, "soll", "gmbh");
    const alt = await alteRechnung(FALSCH, FALSCH);
    const eroeffnen = () =>
      buchhaltung.createManualEntry(
        ACTOR,
        {
          kind: "eroeffnung",
          date: "2026-01-01",
          description: "Eröffnung",
          lines: [
            { account: konto, debit: 100, credit: 0 },
            { account: "9000", debit: 0, credit: 100 },
          ],
        },
        HEUTE,
      );
    await expect(eroeffnen()).rejects.toThrow("Vor dem 01.01.2026 gibt es schon Buchungen");
    expect(await buchhaltung.firstEntryBefore((await import("../../db/index.ts")).db, "2026-01-01")).toBe(FALSCH);
    await stornieren(alt);
    await eroeffnen();
    expect(await buchhaltung.beginnDerBuecher()).toEqual({ date: "2026-01-01", eroeffnung: true });
  });
});
