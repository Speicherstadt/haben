import { ACCOUNTS } from "@haben/core";
import { datevSalden, parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

describe.skipIf(!testDatabaseUrl)("DATEV-Export (Postgres)", () => {
  let datev: typeof import("./datev-export.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let ledger: typeof import("../buchhaltung/ledger.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    datev = await import("./datev-export.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    ledger = await import("../buchhaltung/ledger.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate vat_frequencies, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
  });

  function kunde(name: string) {
    return contacts.createContact(actor, {
      kundennummer: "",
      name,
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
  }

  it("exportiert das Journal mit Rechnungsnummern; Salden wie in der Saldenliste", async () => {
    await expect(datev.datevExport(2026)).rejects.toThrow(/Berater- und Mandantennummer/);
    await expect(datev.saveDatevNumbers(actor, { beraterNr: "12", mandantNr: "1" })).rejects.toThrow(/4 bis 7 Ziffern/);
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003" });

    const contact = await kunde("Nordwerk GmbH");
    const input = {
      contactId: contact.id,
      issueDate: "2026-09-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd" as const,
      note: "",
      lines: [
        { description: "Beratung", quantity: 10_000, unit: "Std." as const, unitPrice: 10_000, taxRate: 1900 as const },
        { description: "Fachbuch", quantity: 1000, unit: "Stk." as const, unitPrice: 5_000, taxRate: 700 as const },
      ],
    };
    const invoice = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, input)).id, kleinunternehmerStand);

    const { bytes, filename, bookings } = await datev.datevExport(2026, new Date(2026, 9, 4, 8, 0, 0));
    expect(filename).toBe("EXTF_Buchungsstapel_2026.csv");
    const stack = parseDatevBuchungsstapel(bytes);
    expect(stack.header).toMatchObject({ beraterNr: "29098", mandantNr: "55003", kontenrahmen: "SKR03", dateFrom: "2026-01-01", dateTo: "2026-12-31" });
    expect(stack.bookings).toHaveLength(bookings);
    expect(stack.bookings.every((b) => b.voucherField1 === invoice.number && b.side === "S")).toBe(true);
    // Erlöse 19 % und 7 % auf Automatikkonten mit BU 40, die Steuer auf Umsatzsteuer nicht fällig ohne Schlüssel
    expect(stack.bookings.map((b) => `${b.account}/${b.contraAccount}/${b.buKey}/${b.amount}`).sort()).toEqual(
      ["1400/8400/40/100000", "1400/1766//19000", "1400/8300/40/5000", "1400/1761//350"].sort(),
    );

    const saldo = new Map<string, number>();
    for (const b of stack.bookings) {
      saldo.set(b.account, (saldo.get(b.account) ?? 0) + b.amount);
      saldo.set(b.contraAccount, (saldo.get(b.contraAccount) ?? 0) - b.amount);
    }
    const liste = await ledger.saldenliste(ledger.ledgerRange({ beginnMonat: 1 }, 2026));
    expect(liste.length).toBeGreaterThan(0);
    for (const zeile of liste) expect(saldo.get(zeile.account) ?? 0, zeile.account).toBe(zeile.saldo);

    // Nach einem Wechsel des Kontenrahmens bleibt das Jahr im Rahmen seiner Buchungen exportierbar. Mitten im Jahr
    // lehnt die Datenbank den Wechsel ab (0065); gemischte Rahmen gibt es nur in Daten von vorher oder an Haben vorbei.
    // Sie prüft das laufende Jahr, darum hier eine Buchung von heute.
    await bucheFuer(contact.id, today(), 10_000);
    await expect(sql`update company set kontenrahmen = 'SKR04'`).rejects.toThrow(/schon Buchungen/);
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update company set kontenrahmen = 'SKR04'`;
    });
    expect(parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes).header.kontenrahmen).toBe("SKR03");
    // Haben bucht in das Jahr nichts mehr im neuen Rahmen (ledger.post)
    await expect(invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, input)).id, kleinunternehmerStand)).rejects.toThrow(
      /Das Jahr 2026 ist im Kontenrahmen SKR03 gebucht/,
    );
    // Gemischte Rahmen in einem Jahr aus Daten von vorher: klare Meldung statt eines falschen Stapels
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update company set kontenrahmen = 'SKR03'`;
    });
    await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, input)).id, kleinunternehmerStand);
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update journal_entries set kontenrahmen = 'SKR04' where id = (select id from journal_entries order by created_at desc limit 1)`;
    });
    await expect(datev.datevExport(2026)).rejects.toThrow(/Buchungen in SKR03 und SKR04/);
  });

  function entwurf(contactId: string, issueDate: string, unitPrice: number, serviceFrom: string | null = null) {
    return {
      contactId,
      issueDate,
      serviceFrom,
      serviceTo: serviceFrom ? issueDate : null,
      paymentTermDays: 14,
      format: "zugferd" as const,
      note: "",
      lines: [{ description: `Leistung ${issueDate}`, quantity: 1000, unit: "Stk." as const, unitPrice, taxRate: 1900 as const }],
    };
  }

  async function bucheFuer(contactId: string, issueDate: string, unitPrice: number) {
    const draft = await invoices.createDraft(actor, entwurf(contactId, issueDate, unitPrice));
    return invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  it.each([
    ["gmbh", "SKR03", "rechnung", 1900],
    ["gmbh", "SKR04", "storno", 700],
    ["gmbh", "SKR03", "korrektur", 1900],
    ["einzelunternehmen", "SKR03", "storno", 1900],
    ["einzelunternehmen", "SKR04", "korrektur", 1900],
  ] as const)("Soll mit Leistungszeitraum, %s %s %s %i (#4471)", async (form, kr, fall, satz) => {
    await sql`update company set rechtsform = ${form}, versteuerung = 'soll', kontenrahmen = ${kr}`;
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003" });
    const kontakt = await kunde("Partner GmbH");
    const daten = entwurf(kontakt.id, "2026-03-31", 1_000_00, "2026-03-01");
    const draft = await invoices.createDraft(actor, { ...daten, lines: daten.lines.map((l) => ({ ...l, taxRate: satz })) });
    const rechnung = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    if (fall === "storno") await invoices.cancelInvoice(actor, rechnung.id, "2026-04-01");
    if (fall === "korrektur") {
      const korrektur = await invoices.createCorrection(actor, rechnung.id, "2026-04-01");
      await invoices.updateDraft(actor, korrektur.id, {
        ...entwurf(kontakt.id, "2026-04-01", -100_00, "2026-03-01"),
        serviceTo: daten.serviceTo,
        paymentTermDays: 0,
      });
      await invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand);
    }
    const now = new Date(2026, 4, 1);
    const vorschau = await datev.datevSteuerVorschau(2026, "jahr");
    const mit = parseDatevBuchungsstapel((await datev.datevExport(2026, now, undefined, "jahr", vorschau.stand)).bytes).bookings;
    const ohne = parseDatevBuchungsstapel((await datev.datevExport(2026, now)).bytes).bookings;
    const a = ACCOUNTS[kr];
    const brutto = satz === 1900 ? 1_190_00 : 1_070_00;
    const zeile = { account: a.forderungen, contraAccount: a.erloese[satz], buKey: "" };
    expect(ohne).toContainEqual(expect.objectContaining({ ...zeile, buKey: "40", amount: 1_000_00 }));
    expect(mit).toMatchObject([
      { ...zeile, date: "2026-03-31", side: "S", amount: brutto },
      ...(fall === "rechnung" ? [] : [{ ...zeile, date: "2026-04-01", side: "H", amount: fall === "storno" ? brutto : 119_00 }]),
    ]);
    expect(vorschau.buchungen).toEqual([]);
    for (const monat of ["2026-03", "2026-04"]) {
      const salden = (zeilen: typeof mit) =>
        datevSalden(
          zeilen.filter((z) => z.date.startsWith(monat)),
          kr,
        );
      expect(salden(mit)).toEqual(salden(ohne));
    }
  });

  it.each([
    ["2026-03-20", "monatlich", true],
    ["2026-02-20", "monatlich", false],
    ["2026-02-20", "vierteljaehrlich", true],
  ] as const)("EÜR mit Soll, nachträglich zugeordnete Zahlung am %s bei %s (#4471)", async (date, frequency, gemeinsam) => {
    await sql`update company set rechtsform = 'einzelunternehmen', versteuerung = 'soll'`;
    await sql`insert into vat_frequencies (year, frequency) values (2026, ${frequency})`;
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003" });
    const daten = entwurf((await kunde("Partner GmbH")).id, "2026-03-31", 1_000_00, "2026-03-01");
    const draft = await invoices.createDraft(actor, daten);
    const rechnung = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    const bank = await import("../bank/index.ts");
    await bank.createCashInvoiceEntry(actor, { invoiceId: rechnung.id, date, amount: 1_190_00 }, "2026-04-01");

    const now = new Date(2026, 3, 1);
    const vorschau = await datev.datevSteuerVorschau(2026, "q1");
    const mit = await datev.datevExport(2026, now, undefined, "q1", vorschau.stand);
    const ohne = await datev.datevExport(2026, now, undefined, "q1");
    if (!gemeinsam) {
      expect(mit.bytes).toEqual(ohne.bytes);
      expect(vorschau.buchungen).toContainEqual(expect.objectContaining({ date, voucher: rechnung.number }));
      return;
    }
    const zeilen = parseDatevBuchungsstapel(mit.bytes).bookings;
    expect(zeilen.map((z) => [z.date, z.account, z.contraAccount, z.amount, z.buKey])).toEqual([
      [date, "1000", "1400", 1_190_00, ""],
      ["2026-03-31", "1400", "8400", 1_190_00, ""],
    ]);
    expect(datevSalden(zeilen, "SKR03")).toEqual(datevSalden(parseDatevBuchungsstapel(ohne.bytes).bookings, "SKR03"));
    expect(vorschau.buchungen).toEqual([]);
  });

  it.each(["ist", "soll"])("Zahlung im Februar vor Leistung im März bleibt bei %s im Quartalsstapel getrennt (#4471)", async (modus) => {
    await sql`update company set rechtsform = 'gmbh', versteuerung = ${modus}`;
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003" });
    const daten = entwurf((await kunde("Partner GmbH")).id, "2026-03-31", 1_000_00, "2026-03-01");
    const draft = await invoices.createDraft(actor, daten);
    const rechnung = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    const bank = await import("../bank/index.ts");
    await bank.createCashInvoiceEntry(actor, { invoiceId: rechnung.id, date: "2026-02-20", amount: 1_190_00 }, "2026-04-01");
    const now = new Date(2026, 3, 1);
    const vorschau = await datev.datevSteuerVorschau(2026, "q1");
    const mit = await datev.datevExport(2026, now, undefined, "q1", vorschau.stand);
    const ohne = await datev.datevExport(2026, now, undefined, "q1");
    expect(mit.bytes).toEqual(ohne.bytes);
    expect(vorschau.buchungen).toContainEqual(expect.objectContaining({ date: "2026-02-20", voucher: rechnung.number }));
    expect(parseDatevBuchungsstapel(mit.bytes).bookings).toContainEqual(expect.objectContaining({ date: "2026-03-31", contraAccount: "8400", buKey: "40" }));
  });

  it("liest die Steuerschlüssel aus dem Journal auch mit Personenkonten", async () => {
    await sql`update company set versteuerung = 'soll'`;
    const now = new Date(2026, 9, 4);
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003", personenkontenAb: 2026 }, now);
    const kontakt = await kunde("Partner GmbH");
    await bucheFuer(kontakt.id, "2026-03-01", 300_00);
    const vorschau = await datev.datevSteuerVorschau(2026, "m3");
    expect(vorschau.buchungen).toEqual([]);
    const mitSteuer = await datev.datevExport(2026, now, { id: actor, role: "inhaber", festhalten: true }, "m3", vorschau.stand);
    expect(parseDatevBuchungsstapel(mitSteuer.bytes).bookings).toMatchObject([{ account: "10000", contraAccount: "8400", buKey: "", amount: 357_00 }]);
  });

  it("lehnt eine veraltete Vorschau vor der Nummernvergabe ab", async () => {
    const now = new Date(2026, 9, 4);
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003", personenkontenAb: 2026 }, now);
    const kontakt = await kunde("Test GmbH");
    const leer = await datev.datevSteuerVorschau(2026, "m5");
    const rechnung = await bucheFuer(kontakt.id, "2026-05-04", 100_00);
    const exporteur = { id: actor, role: "inhaber" as const, festhalten: true };
    const aktuell = await datev.datevSteuerVorschau(2026, "m5");
    expect(aktuell.buchungen).toMatchObject([{ date: "2026-05-04", voucher: rechnung.number }]);
    expect((await datev.datevSteuerVorschau(2026, "m6")).buchungen).toEqual([]);
    await expect(datev.datevExport(2026, now, exporteur, "m5", leer.stand)).rejects.toThrow(/Vorschau/);
    expect(await sql`select debitor_nr from contacts where id = ${kontakt.id}`).toMatchObject([{ debitor_nr: null }]);
    expect(await sql`select * from datev_personenkonten`).toHaveLength(0);
    expect(await sql`select * from datev_exports`).toHaveLength(0);
    const stapel = await datev.datevExport(2026, now, exporteur, "m5", aktuell.stand);
    expect(parseDatevBuchungsstapel(stapel.bytes).bookings).toContainEqual(expect.objectContaining({ account: "10000", contraAccount: "8400", buKey: "40" }));
  });

  it("exportiert einen Monat oder ein Quartal; zwölf Monatsexporte ergeben den Jahresexport", async () => {
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003" });
    const contact = await kunde("Südwind GmbH");
    const buche = (date: string, price: number) => bucheFuer(contact.id, date, price);
    const jan = await buche("2026-01-15", 10_000);
    const feb = await buche("2026-02-28", 20_000);
    const mar1 = await buche("2026-03-01", 30_000);
    const mar2 = await buche("2026-03-31", 40_000);
    const apr = await buche("2026-04-01", 50_000);
    const jul = await buche("2026-07-10", 60_000);
    const nov = await buche("2026-11-20", 70_000);

    // Monat März 2026: genau 01.03. bis 31.03.2026, Kopf 20260301/20260331
    const maerz = await datev.datevExport(2026, new Date(2026, 11, 1), undefined, "m3");
    expect(maerz.filename).toBe("EXTF_Buchungsstapel_2026-03.csv");
    const [kopfMaerz] = new TextDecoder("windows-1252").decode(maerz.bytes).split("\r\n");
    expect(kopfMaerz).toContain(";20260101;4;20260301;20260331;");
    const maerzStack = parseDatevBuchungsstapel(maerz.bytes);
    expect(maerzStack.header).toMatchObject({ dateFrom: "2026-03-01", dateTo: "2026-03-31" });
    expect([...new Set(maerzStack.bookings.map((b) => b.voucherField1))].sort()).toEqual([mar1.number, mar2.number].sort());

    // 1. Quartal 2026: 01.01. bis 31.03.2026
    const q1 = await datev.datevExport(2026, new Date(2026, 11, 1), undefined, "q1");
    expect(q1.filename).toBe("EXTF_Buchungsstapel_2026-Q1.csv");
    const q1Stack = parseDatevBuchungsstapel(q1.bytes);
    expect(q1Stack.header).toMatchObject({ dateFrom: "2026-01-01", dateTo: "2026-03-31" });
    expect([...new Set(q1Stack.bookings.map((b) => b.voucherField1))].sort()).toEqual([jan.number, feb.number, mar1.number, mar2.number].sort());

    // Leerer Monat und Schaltjahr-Februar: gültige Datei ohne Buchungen, korrektes Monatsende
    const mai = await datev.datevExport(2026, new Date(2026, 11, 1), undefined, "m5");
    expect(mai.bookings).toBe(0);
    expect(parseDatevBuchungsstapel(mai.bytes).header).toMatchObject({ dateFrom: "2026-05-01", dateTo: "2026-05-31" });
    const febSchaltjahr = await datev.datevExport(2024, new Date(2026, 11, 1), undefined, "m2");
    expect(parseDatevBuchungsstapel(febSchaltjahr.bytes).header).toMatchObject({ dateFrom: "2024-02-01", dateTo: "2024-02-29" });

    // Summe der zwölf Monatsexporte ergibt den Jahresexport
    const jahr = await datev.datevExport(2026, new Date(2026, 11, 1));
    const jahrStack = parseDatevBuchungsstapel(jahr.bytes);
    expect([...new Set(jahrStack.bookings.map((b) => b.voucherField1))].sort()).toEqual(
      [jan.number, feb.number, mar1.number, mar2.number, apr.number, jul.number, nov.number].sort(),
    );

    const monatsBuchungen = [];
    for (let monat = 1; monat <= 12; monat++) {
      const m = await datev.datevExport(2026, new Date(2026, 11, 1), undefined, `m${monat}`);
      monatsBuchungen.push(...parseDatevBuchungsstapel(m.bytes).bookings);
    }
    expect(monatsBuchungen).toHaveLength(jahrStack.bookings.length);

    const summen = (list: typeof jahrStack.bookings) => {
      const map = new Map<string, number>();
      for (const b of list) {
        map.set(b.account, (map.get(b.account) ?? 0) + b.amount);
        map.set(b.contraAccount, (map.get(b.contraAccount) ?? 0) - b.amount);
      }
      return map;
    };
    expect(summen(monatsBuchungen)).toEqual(summen(jahrStack.bookings));
  });
});
