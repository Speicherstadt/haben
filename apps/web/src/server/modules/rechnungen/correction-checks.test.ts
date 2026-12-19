import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Festschreiben einer Rechnungskorrektur (#2037). Eine Korrektur über den vollen, noch unbezahlten Rechnungsbetrag
 * hebt die Rechnung auf und ist ein Storno; das wird abgewiesen, bevor versiegelt wird, statt erst beim Verrechnen
 * (#877). Die Regel rechnet netto in der Währung der Rechnung und nur, solange nichts bezahlt ist; eine Schlussrechnung
 * und eine als bereits bezahlt ausgestellte Rechnung sind ausgenommen. Ist ein Teil als Skonto oder Forderungsausfall
 * ausgebucht, bleibt je Steuersatz in Euro mindestens dieser Teil stehen, Netto wie Steuer (#2121).
 */
describe.skipIf(!testDatabaseUrl)("Rechnungskorrektur: Festschreiben (Postgres)", () => {
  let bank: typeof import("../bank/index.ts");
  let invoices: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("../bank/index.ts");
    invoices = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Entwurf einer Rechnung oder Korrektur, eine Zeile, brutto = netto × 1,19 */
  async function entwurf(art: "rechnung" | "korrektur", netto: number, correctsFor?: string) {
    return invoices.createDraft(
      actor,
      {
        contactId,
        issueDate: "2026-09-01",
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900 }],
      },
      art === "korrektur" ? { kind: "korrektur", correctsId: correctsFor! } : {},
    );
  }

  /** Schreibt fest und gibt die Id zurück */
  async function fest(art: "rechnung" | "korrektur", netto: number, correctsFor?: string): Promise<string> {
    const draft = await entwurf(art, netto, correctsFor);
    return (await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand)).id;
  }

  /** Umsatz auf dem Geschäftskonto, wie aus dem Kontoauszug */
  async function umsatz(betrag: number): Promise<string> {
    const [konto] = await sql`insert into bank_accounts (name, iban, purpose) values ('Geschäftskonto', 'DE89370400440532013000', 'geschaeft') returning id`;
    const [import_] = await sql`
      insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${(konto as { id: string }).id}, 'umsatz.csv', ${"a".repeat(64)}, 'swan', 1, 0) returning id`;
    const [zeile] = await sql`
      insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, dedup_hash)
      values (${(konto as { id: string }).id}, ${(import_ as { id: string }).id}, '2026-10-01', ${betrag}, 'Nordwerk Software GmbH', ${`h${betrag}`})
      returning id`;
    return (zeile as { id: string }).id;
  }

  /** Zahlungseingang über die Bank, ganz zugeordnet */
  async function zahle(invoiceId: string, betrag: number): Promise<void> {
    await bank.allocate(actor, { kind: "invoice", transactionId: await umsatz(betrag), invoiceId, amount: betrag });
  }

  /** Entwurf in USD zum Kurs 1,20, eine Zeile */
  const usd = (netto: number) => ({
    contactId,
    issueDate: "2026-09-01",
    serviceFrom: null,
    serviceTo: null,
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    currency: "USD",
    exchangeRate: "1,20",
    lines: [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: netto, taxRate: 1900 as const }],
  });

  async function offen(id: string): Promise<number> {
    const [row] = await invoices.listInvoices("2026-11-20", id);
    return row!.open;
  }

  beforeEach(async () => {
    await leeren(sql)`truncate invoice_settlements, dunnings, journal_lines, journal_entries, allocations, write_offs,
      cash_entries, invoice_taxes, invoice_lines, invoices, invoice_number_counters, bank_transactions, bank_imports,
      bank_accounts, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban,
        versteuerung, kontenrahmen, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'soll', 'SKR03', 14)`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "10001",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "rechnung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    contactId = contact.id;
  }, 60_000);

  it("weist eine Korrektur über den vollen, unbezahlten Rechnungsbetrag beim Festschreiben ab", async () => {
    const rechnung = await fest("rechnung", 13_361);
    expect(await offen(rechnung)).toBe(15_900);

    const korrektur = await entwurf("korrektur", -13_361, rechnung);
    await expect(invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand)).rejects.toThrow(/ist ein Storno/);

    // Der Entwurf bleibt Entwurf, nichts ist versiegelt
    const [zeile] = await invoices.listInvoices("2026-11-20", korrektur.id);
    expect(zeile).toMatchObject({ status: "draft" });
  }, 60_000);

  it("weist eine Korrektur über den vollen Betrag einer ausgebuchten Rechnung ab (#2121)", async () => {
    // Eine Ausbuchung zählt für „offen“ wie eine Zahlung, hebt die Rechnung aber nicht auf: Ohne eigene Prüfung ginge
    // die Korrektur durch und die Rechnung wäre doppelt erledigt, einmal als Forderungsausfall und einmal als Storno.
    const rechnung = await fest("rechnung", 13_361);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10" });
    expect(await offen(rechnung)).toBe(0);

    const korrektur = await entwurf("korrektur", -13_361, rechnung);
    await expect(invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand)).rejects.toThrow(/ausgebucht/);

    const [zeile] = await invoices.listInvoices("2026-11-20", korrektur.id);
    expect(zeile).toMatchObject({ status: "draft" });
  }, 60_000);

  it("lässt die Aufhebung einer nur teilweise ausgebuchten Rechnung ebenfalls nicht zu (#2121)", async () => {
    const rechnung = await fest("rechnung", 13_361);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 5_000 });
    expect(await offen(rechnung)).toBe(10_900);

    const korrektur = await entwurf("korrektur", -13_361, rechnung);
    await expect(invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand)).rejects.toThrow(/ausgebucht/);
  }, 60_000);

  it("lässt eine Teilkorrektur einer teilweise ausgebuchten Rechnung zu, solange sie den ausgebuchten Teil stehen lässt (#2121)", async () => {
    const rechnung = await fest("rechnung", 13_361);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 5_000 });
    const teil = await fest("korrektur", -1_470, rechnung);
    expect(await offen(teil)).toBe(-1_750);
  }, 60_000);

  it("weist nach vollem Forderungsausfall auch eine Teilkorrektur ab, bei SKR04 und Ist-Versteuerung (#2121)", async () => {
    // Der Forderungsausfall hat Erlös und Umsatzsteuer schon ganz gemindert (§ 17 Abs. 2 Nr. 1 UStG). Jede Korrektur
    // minderte dasselbe Entgelt ein zweites Mal und stünde als Guthaben eines Kunden offen, der nie gezahlt hat.
    await sql`update company set kontenrahmen = 'SKR04', versteuerung = 'ist'`;
    const rechnung = await fest("rechnung", 13_361);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10" });

    const teil = await entwurf("korrektur", -1_470, rechnung);
    await expect(invoices.finalizeInvoice(actor, teil.id, kleinunternehmerStand)).rejects.toThrow(
      /159,00\u00a0€ sind als Skonto oder Forderungsausfall ausgebucht/,
    );
    const [zeile] = await invoices.listInvoices("2026-11-20", teil.id);
    expect(zeile).toMatchObject({ status: "draft" });
  }, 60_000);

  it("mindert nach Skonto aus dem Bankabgleich höchstens bis auf das Skonto (#2121)", async () => {
    // 155,00 € gezahlt, 4,00 € Skonto: Zurück an den Kunden gehen höchstens die 155,00 €. Gesamtstand 3,36 € netto
    // ergibt 0,64 € Steuer und 4,00 € brutto, 3,35 € netto nur 3,99 € (#2079).
    const rechnung = await fest("rechnung", 13_361);
    await bank.allocateWithRest(actor, { transactionId: await umsatz(15_500), target: { kind: "invoice", invoiceId: rechnung }, rest: "skonto" });

    const zuViel = await entwurf("korrektur", -13_026, rechnung);
    await expect(invoices.finalizeInvoice(actor, zuViel.id, kleinunternehmerStand)).rejects.toThrow(/im Bankabgleich/);
    await invoices.deleteDraft(actor, zuViel.id);

    const genau = await fest("korrektur", -13_025, rechnung);
    expect(await offen(genau)).toBe(-15_500);
  }, 60_000);

  it("prüft den Deckel mit der Steuer, die das Festschreiben rechnet, nicht mit der des älteren Entwurfs (#2121)", async () => {
    // 100,00 € netto. Der Entwurf −28,03 € rechnet seine Steuer gegen 100,00 € (71,97 → 13,67: −5,33 €). Danach wird
    // −34,03 € festgeschrieben (65,97 → 12,53: −6,47 €, brutto −40,50 €). Beim Festschreiben rechnet der Entwurf gegen
    // 65,97 € (37,94 → 7,21: −5,32 €, brutto −33,35 €): Es bleiben 45,15 €, genau der Forderungsausfall (#2079).
    const rechnung = await fest("rechnung", 10_000);
    const spaeter = await entwurf("korrektur", -2_803, rechnung);
    await fest("korrektur", -3_403, rechnung);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 4_515 });

    const gruende = await (await import("./invoice-finalize-issues.ts")).finalizeIssues(spaeter.id);
    expect(gruende.filter((g) => /ausgebucht/.test(g))).toEqual([]);
    const korrektur = await invoices.finalizeInvoice(actor, spaeter.id, kleinunternehmerStand);
    expect(await offen(korrektur.id)).toBe(-3_335);
  }, 60_000);

  it("prüft beim Deckel brutto je Satz: dasselbe Netto mit 1 Cent weniger Steuer reicht nicht (#2121)", async () => {
    // 133,61 € netto, 159,00 € brutto. Der Forderungsausfall über 15,00 € trägt 12,60 € netto und 2,40 € Steuer.
    // −121,01 € lässt 12,60 € netto stehen, darauf nur 2,39 € Steuer (#2079); −121,00 € lässt 12,61 € und 2,40 € stehen.
    const rechnung = await fest("rechnung", 13_361);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 1_500 });

    const zuViel = await entwurf("korrektur", -12_101, rechnung);
    await expect(invoices.finalizeInvoice(actor, zuViel.id, kleinunternehmerStand)).rejects.toThrow(/je Steuersatz/);
    await invoices.deleteDraft(actor, zuViel.id);

    const genau = await fest("korrektur", -12_100, rechnung);
    expect(await offen(genau)).toBe(-14_399);
  }, 60_000);

  it("liest die Anteile eines Forderungsausfalls nach Teilzahlung, wie sie gebucht sind (#2121)", async () => {
    // 79,50 € von 159,00 € gezahlt (66,80 € netto, 12,70 € Steuer), der Rest als Forderungsausfall gebucht: 66,81 € netto,
    // 12,69 € Steuer. Aus dem Betrag allein gerechnet wären es 66,80 € und 12,70 €. −66,80 € lässt genau 66,81 € und
    // 12,69 € stehen und gibt dem Kunden die gezahlten 79,50 € zurück.
    const rechnung = await fest("rechnung", 13_361);
    await zahle(rechnung, 7_950);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10" });

    const genau = await fest("korrektur", -6_680, rechnung);
    expect(await offen(genau)).toBe(-7_950);
  }, 60_000);

  it("lässt nach Teilzahlung und Forderungsausfall genau die Zahlung zurückgeben (#2121)", async () => {
    // 1,02 € gezahlt (0,86 € netto, 0,16 € Steuer), der Rest 157,98 € ausgebucht: 132,75 € netto, 25,23 € Steuer. −0,85 €
    // netto lassen 132,76 € und darauf 25,22 € stehen, zusammen 157,98 €; die Korrektur gibt genau die 1,02 € zurück.
    // −0,86 € ließen nur 157,97 € stehen. Verglichen wird brutto je Satz: Netto und Steuer einzeln verlangten 2 Cent mehr.
    const rechnung = await fest("rechnung", 13_361);
    await zahle(rechnung, 102);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10" });

    const zuViel = await entwurf("korrektur", -86, rechnung);
    await expect(invoices.finalizeInvoice(actor, zuViel.id, kleinunternehmerStand)).rejects.toThrow(/ausgebucht/);
    await invoices.deleteDraft(actor, zuViel.id);

    const genau = await fest("korrektur", -85, rechnung);
    expect(await offen(genau)).toBe(-102);
  }, 60_000);

  /** Rechnung oder Korrektur mit je einer Position zu 19 % und 7 %, Netto in Cent */
  async function zweiSaetze(netto19: number, netto7: number, correctsFor?: string) {
    const lines = [
      { description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: netto19, taxRate: 1900 as const },
      { description: "Fachbuch", quantity: 1000, unit: "Stk." as const, unitPrice: netto7, taxRate: 700 as const },
    ].filter((line) => line.unitPrice !== 0);
    const draft = await invoices.createDraft(
      actor,
      { contactId, issueDate: "2026-09-01", serviceFrom: null, serviceTo: null, paymentTermDays: 14, format: "zugferd", note: "", lines },
      correctsFor ? { kind: "korrektur", correctsId: correctsFor } : {},
    );
    return draft;
  }

  it("prüft den Deckel je Steuersatz: eine Korrektur nur zu 19 % darf dort nicht unter den ausgebuchten Anteil mindern (#2121)", async () => {
    // 100,00 € zu 19 % und 100,00 € zu 7 %, brutto 226,00 €. Der Forderungsausfall über 100,00 € verteilt sich nach dem
    // Mix: 44,25 € netto und 8,41 € Steuer zu 19 %. Eine Korrektur über die ganzen 100,00 € zu 19 % lässt brutto 107,00 €
    // stehen, mehr als ausgebucht, minderte zu 19 % aber Entgelt und Steuer ein zweites Mal (§ 17 UStG je Steuersatz).
    const rechnung = (await invoices.finalizeInvoice(actor, (await zweiSaetze(10_000, 10_000)).id, kleinunternehmerStand)).id;
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 10_000 });

    const zuViel = await zweiSaetze(-10_000, 0, rechnung);
    await expect(invoices.finalizeInvoice(actor, zuViel.id, kleinunternehmerStand)).rejects.toThrow(/je Steuersatz/);
    await invoices.deleteDraft(actor, zuViel.id);

    // −30,00 € zu 19 % lässt dort 70,00 € netto und 13,30 € Steuer stehen, mehr als die 44,25 € und 8,41 € ausgebucht
    const teil = await invoices.finalizeInvoice(actor, (await zweiSaetze(-3_000, 0, rechnung)).id, kleinunternehmerStand);
    expect(await offen(teil.id)).toBe(-3_570);
  }, 60_000);

  it("liest die Anteile einer Ausbuchung nach einer Verrechnung wie die Voranmeldung (#2121)", async () => {
    // Der 19-%-Teil ist korrigiert und verrechnet; der Forderungsausfall über 53,50 € trifft nur noch 7 %: 50,00 € netto,
    // 3,50 € Steuer. Nach dem Mix der ganzen Rechnung gerechnet läge ein Teil davon zu 19 %, wo nichts mehr steht.
    const rechnung = (await invoices.finalizeInvoice(actor, (await zweiSaetze(10_000, 10_000)).id, kleinunternehmerStand)).id;
    const k1 = (await invoices.finalizeInvoice(actor, (await zweiSaetze(-10_000, 0, rechnung)).id, kleinunternehmerStand)).id;
    await invoices.settleInvoices(actor, { invoiceId: rechnung, counterInvoiceId: k1, amount: 11_900, date: "2026-11-05", note: "Gutschrift" });
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 5_350 });

    const zuViel = await zweiSaetze(0, -6_000, rechnung);
    await expect(invoices.finalizeInvoice(actor, zuViel.id, kleinunternehmerStand)).rejects.toThrow(/je Steuersatz/);
    await invoices.deleteDraft(actor, zuViel.id);

    // −50,00 € zu 7 % lässt dort genau 50,00 € netto und 3,50 € Steuer stehen
    const genau = await invoices.finalizeInvoice(actor, (await zweiSaetze(0, -5_000, rechnung)).id, kleinunternehmerStand);
    expect(genau).toMatchObject({ status: "final" });
  }, 60_000);

  it("lässt beim Deckel auch einen Satz ohne Anteil der Ausbuchung nicht unter 0 fallen (#2121)", async () => {
    // Nach Korrektur und Verrechnung des 19-%-Teils trägt der Forderungsausfall nur einen Anteil zu 7 %. Eine weitere
    // Korrektur zu 19 % ließe dort −10,00 € netto stehen; über alle Sätze bliebe netto noch genug.
    const rechnung = (await invoices.finalizeInvoice(actor, (await zweiSaetze(10_000, 10_000)).id, kleinunternehmerStand)).id;
    const k1 = (await invoices.finalizeInvoice(actor, (await zweiSaetze(-10_000, 0, rechnung)).id, kleinunternehmerStand)).id;
    await invoices.settleInvoices(actor, { invoiceId: rechnung, counterInvoiceId: k1, amount: 11_900, date: "2026-11-05", note: "Gutschrift" });
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 5_350 });

    const k2 = await zweiSaetze(-1_000, 0, rechnung);
    await expect(invoices.finalizeInvoice(actor, k2.id, kleinunternehmerStand)).rejects.toThrow(/je Steuersatz/);
  }, 60_000);

  /** Abschlag 1.000,00 € zu 19 %, Schlussrechnung 800,00 € zu 19 % und 700,00 € zu 7 %: zu 19 % stehen −200,00 € netto */
  async function schlussMitAbschlag(): Promise<string> {
    const basis = { contactId, issueDate: "2026-09-01", serviceFrom: "2026-09-01", serviceTo: null, paymentTermDays: 14, format: "zugferd" as const, note: "" };
    const abschlag = await invoices.finalizeInvoice(
      actor,
      (
        await invoices.createDraft(actor, {
          ...basis,
          variant: "abschlag",
          lines: [{ description: "Abschlag", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
        })
      ).id,
      kleinunternehmerStand,
    );
    const lines = [
      { description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: 80_000, taxRate: 1900 as const },
      { description: "Fachbuch", quantity: 1000, unit: "Stk." as const, unitPrice: 70_000, taxRate: 700 as const },
    ];
    const entwurfSchluss = await invoices.createDraft(actor, { ...basis, variant: "schluss", deducts: [abschlag.id], lines });
    return (await invoices.finalizeInvoice(actor, entwurfSchluss.id, kleinunternehmerStand)).id;
  }

  it("lässt bei einer Schlussrechnung einen durch den Abschlag negativen Satz stehen und korrigiert einen anderen (#2121)", async () => {
    const schluss = await schlussMitAbschlag();
    const korrektur = await invoices.finalizeInvoice(actor, (await zweiSaetze(0, -10_000, schluss)).id, kleinunternehmerStand);
    expect(korrektur).toMatchObject({ status: "final" });
  }, 60_000);

  it("prüft den Deckel nur für die Sätze, die die Korrektur mindert, auch bei einer Schlussrechnung (#2121)", async () => {
    // Forderungsausfall über die Hälfte des Rests (255,50 €): zu 7 % 350,00 € netto und 24,50 € Steuer, zu 19 % ein negativer
    // Anteil. Die Korrektur zu 7 % lässt dort 600,00 € stehen; der unberührte 19-%-Satz zählt nicht.
    const schluss = await schlussMitAbschlag();
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: schluss, date: "2026-11-10", amount: 25_550 });
    const erlaubt = await invoices.finalizeInvoice(actor, (await zweiSaetze(0, -10_000, schluss)).id, kleinunternehmerStand);
    expect(erlaubt).toMatchObject({ status: "final" });

    // Weitere −300,00 € zu 7 % ließen dort 300,00 € stehen, weniger als die ausgebuchten 350,00 €
    const zuViel = await zweiSaetze(0, -30_000, schluss);
    await expect(invoices.finalizeInvoice(actor, zuViel.id, kleinunternehmerStand)).rejects.toThrow(/je Steuersatz/);
  }, 60_000);

  it("verlangt beim Deckel auch über alle Sätze mindestens den ausgebuchten Betrag (#2121)", async () => {
    // Schluss 511,00 € brutto, davon 255,50 € als Forderungsausfall. −340,00 € zu 7 % lassen dort 360,00 € netto und
    // 25,20 € Steuer stehen, mehr als der Anteil; über alle Sätze blieben aber nur 147,20 €, ein Guthaben ohne Zahlung.
    const schluss = await schlussMitAbschlag();
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: schluss, date: "2026-11-10", amount: 25_550 });
    const zuViel = await zweiSaetze(0, -34_000, schluss);
    await expect(invoices.finalizeInvoice(actor, zuViel.id, kleinunternehmerStand)).rejects.toThrow(
      /255,50\u00a0€ sind als Skonto oder Forderungsausfall ausgebucht/,
    );
  }, 60_000);

  it("prüft den Deckel auch zum Datum der Korrektur, wenn die Ausbuchung später aufgehoben wurde (#2121)", async () => {
    // Forderungsausfall am 05.10., aufgehoben am 05.11. Eine Korrektur vom 20.10. minderte im Oktober die schon ganz
    // ausgebuchte Umsatzsteuer ein zweites Mal; die Aufhebung gleicht das erst im November aus.
    const rechnung = await fest("rechnung", 10_000);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-10-05" });
    const [ausbuchung] = await sql`select id from write_offs where invoice_id = ${rechnung}`;
    await bank.reverseWriteOff(actor, (ausbuchung as { id: string }).id, "2026-11-05");

    const korrekturVom = (issueDate: string) =>
      invoices.createDraft(
        actor,
        {
          contactId,
          issueDate,
          serviceFrom: null,
          serviceTo: null,
          paymentTermDays: 14,
          format: "zugferd",
          note: "",
          lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: -5_000, taxRate: 1900 }],
        },
        { kind: "korrektur", correctsId: rechnung },
      );
    const rueckdatiert = await korrekturVom("2026-10-20");
    await expect(invoices.finalizeInvoice(actor, rueckdatiert.id, kleinunternehmerStand)).rejects.toThrow(/ausgebucht/);
    await invoices.deleteDraft(actor, rueckdatiert.id);

    // Nach der Aufhebung datiert, trifft die Korrektur nichts Ausgebuchtes
    const danach = await invoices.finalizeInvoice(actor, (await korrekturVom("2026-11-10")).id, kleinunternehmerStand);
    expect(danach).toMatchObject({ status: "final" });
  }, 60_000);

  it("zählt zum Datum der Korrektur nur die Korrekturen bis zu diesem Tag (#2121)", async () => {
    // 119,00 €; 47,60 € ausgebucht vom 05.10. bis 05.11.; Korrektur vom 10.11. über −47,60 €. Eine danach erfasste
    // Korrektur vom 20.10. über −35,70 € lässt am 20.10. 83,30 € stehen, genug für die damals ausgebuchten 47,60 €.
    const rechnung = await fest("rechnung", 10_000);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-10-05", amount: 4_760 });
    const [ausbuchung] = await sql`select id from write_offs where invoice_id = ${rechnung}`;
    await bank.reverseWriteOff(actor, (ausbuchung as { id: string }).id, "2026-11-05");
    const korrekturVom = async (issueDate: string, netto: number) =>
      invoices.finalizeInvoice(
        actor,
        (
          await invoices.createDraft(
            actor,
            {
              contactId,
              issueDate,
              serviceFrom: null,
              serviceTo: null,
              paymentTermDays: 14,
              format: "zugferd",
              note: "",
              lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900 }],
            },
            { kind: "korrektur", correctsId: rechnung },
          )
        ).id,
        kleinunternehmerStand,
      );
    await korrekturVom("2026-11-10", -4_000);
    expect(await korrekturVom("2026-10-20", -3_000)).toMatchObject({ status: "final" });
  }, 60_000);

  it("prüft den Deckel an jedem späteren Tag, an dem sich Korrekturen oder Ausbuchungen ändern (#2121)", async () => {
    // 119,00 €; 71,40 € ausgebucht vom 05.10. bis 05.11.; Korrektur vom 20.10. über −35,70 € (am 20.10.: 83,30 € stehen).
    // Eine danach erfasste Korrektur vom 10.10. über −35,70 € ließe am 20.10. nur 47,60 € stehen, weniger als ausgebucht.
    const rechnung = await fest("rechnung", 10_000);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-10-05", amount: 7_140 });
    const [ausbuchung] = await sql`select id from write_offs where invoice_id = ${rechnung}`;
    await bank.reverseWriteOff(actor, (ausbuchung as { id: string }).id, "2026-11-05");
    const korrekturVom = async (issueDate: string, netto: number) =>
      invoices.createDraft(
        actor,
        {
          contactId,
          issueDate,
          serviceFrom: null,
          serviceTo: null,
          paymentTermDays: 14,
          format: "zugferd",
          note: "",
          lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900 }],
        },
        { kind: "korrektur", correctsId: rechnung },
      );
    await invoices.finalizeInvoice(actor, (await korrekturVom("2026-10-20", -3_000)).id, kleinunternehmerStand);

    const frueher = await korrekturVom("2026-10-10", -3_000);
    await expect(invoices.finalizeInvoice(actor, frueher.id, kleinunternehmerStand)).rejects.toThrow(/ausgebucht/);
    await invoices.deleteDraft(actor, frueher.id);

    // Nach der Aufhebung datiert, bleibt sie erlaubt
    expect(await invoices.finalizeInvoice(actor, (await korrekturVom("2026-11-10", -3_000)).id, kleinunternehmerStand)).toMatchObject({ status: "final" });
  }, 60_000);

  it("Fremdwährung: lässt die volle Korrektur einer bezahlten Rechnung mit Kursdifferenz zu (#2121)", async () => {
    // Die Kursdifferenz mindert weder Entgelt noch Umsatzsteuer; der Kunde hat die 119,00 USD bezahlt und bekommt sie zurück
    const rechnung = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, usd(10_000))).id, kleinunternehmerStand);
    await bank.allocateWithRest(actor, {
      transactionId: await umsatz(rechnung.gross - 300),
      target: { kind: "invoice", invoiceId: rechnung.id },
      rest: "kursdifferenz",
    });
    expect(await offen(rechnung.id)).toBe(0);

    const entwurfUsd = await invoices.createDraft(actor, usd(-10_000), { kind: "korrektur", correctsId: rechnung.id });
    const korrektur = await invoices.finalizeInvoice(actor, entwurfUsd.id, kleinunternehmerStand);
    expect(await offen(korrektur.id)).toBe(-rechnung.gross);
  }, 60_000);

  it("zählt eine aufgehobene Ausbuchung nicht: die volle Korrektur ist dann wieder ein Storno (#2121)", async () => {
    // Ausbuchung und Aufhebung am Tag der Rechnung; die Korrektur (ebenfalls vom 01.09.) liegt nicht dazwischen
    const rechnung = await fest("rechnung", 13_361);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-09-01" });
    const [ausbuchung] = await sql`select id from write_offs where invoice_id = ${rechnung}`;
    await bank.reverseWriteOff(actor, (ausbuchung as { id: string }).id, "2026-09-01");

    const korrektur = await entwurf("korrektur", -13_361, rechnung);
    await expect(invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand)).rejects.toThrow(/ist ein Storno/);
  }, 60_000);

  it("weist zwei Teilkorrekturen ab, die zusammen genau aufheben", async () => {
    const rechnung = await fest("rechnung", 13_361);
    await fest("korrektur", -6_000, rechnung);

    const zweite = await entwurf("korrektur", -7_361, rechnung);
    await expect(invoices.finalizeInvoice(actor, zweite.id, kleinunternehmerStand)).rejects.toThrow(/ist ein Storno/);
  }, 60_000);

  it("lässt eine Teilkorrektur festzuschreiben", async () => {
    const rechnung = await fest("rechnung", 13_361);
    // −14,70 € netto: Stand 118,91 € → 22,59 € Steuer, die Korrektur −2,80 €, brutto −17,50 € (#2079)
    const teil = await fest("korrektur", -1_470, rechnung);
    expect(await offen(rechnung)).toBe(15_900);
    expect(await offen(teil)).toBe(-1_750);
  }, 60_000);

  it("lässt eine Korrektur über den vollen Betrag zu, wenn die Rechnung schon teilbezahlt ist", async () => {
    const rechnung = await fest("rechnung", 13_361);
    await zahle(rechnung, 5_900);
    expect(await offen(rechnung)).toBe(10_000);

    // Der Kunde schuldet noch 100,00 EUR; eine Korrektur über den vollen Betrag erzeugt ein Guthaben
    const korrektur = await fest("korrektur", -13_361, rechnung);
    expect(await offen(korrektur)).toBe(-15_900);
  }, 60_000);

  it("lässt eine Korrektur über den vollen Betrag zu, wenn die Rechnung voll bezahlt ist", async () => {
    const rechnung = await fest("rechnung", 13_361);
    await zahle(rechnung, 15_900);
    expect(await offen(rechnung)).toBe(0);

    const korrektur = await fest("korrektur", -13_361, rechnung);
    expect(await offen(korrektur)).toBe(-15_900);
  }, 60_000);

  it("meldet nur einen Grund, nicht beide Prüfungen", async () => {
    const rechnung = await fest("rechnung", 13_361);
    const korrektur = await entwurf("korrektur", -13_361, rechnung);
    const gruende = await (await import("./invoice-finalize-issues.ts")).finalizeIssues(korrektur.id);
    const treffer = gruende.filter((g) => /ist ein Storno|unter 0/.test(g));
    expect(treffer).toHaveLength(1);
    expect(treffer[0]).toMatch(/ist ein Storno/);
  }, 60_000);
  it("Fremdwährung: lässt eine Korrektur zu, die in der Rechnungswährung einen Rest übrig lässt", async () => {
    // 100,00 USD und −99,99 USD ergeben beim Kurs 1,20 in Euro dieselben Cent; in USD bleibt 0,01 offen
    const rechnung = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, usd(10_000))).id, kleinunternehmerStand);
    const entwurf = await invoices.createDraft(actor, usd(-9_999), { kind: "korrektur", correctsId: rechnung.id });
    const korrektur = await invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
    expect(korrektur).toMatchObject({ kind: "korrektur", status: "final" });
  }, 60_000);

  it("lässt eine Korrektur über den vollen Betrag einer als bereits bezahlt ausgestellten Rechnung zu", async () => {
    // Die Rechnung sagt dem Kunden „bereits bezahlt“ (XML: TotalPrepaidAmount); vor dem Abgleich bleibt sie in der Liste offen
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      paymentMethod: "bereits_bezahlt",
      paidVia: "PayPal",
      paidOn: "2026-09-01",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 13_361, taxRate: 1900 }],
    });
    const rechnung = (await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand)).id;
    const korrektur = await entwurf("korrektur", -13_361, rechnung);
    expect(await invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand)).toMatchObject({ kind: "korrektur", status: "final" });
  }, 60_000);

  it("weist Korrekturen ab, die netto aufheben, auch wenn die je Beleg gerundete Steuer 1 Cent mehr zurücknimmt", async () => {
    // 100,00 netto; −0,50 rundet −0,095 auf −0,10 USt, −99,50 rundet −18,905 auf −18,91: brutto −0,01 statt 0
    const rechnung = await fest("rechnung", 10_000);
    await fest("korrektur", -50, rechnung);
    const zweite = await entwurf("korrektur", -9_950, rechnung);
    await expect(invoices.finalizeInvoice(actor, zweite.id, kleinunternehmerStand)).rejects.toThrow(/ist ein Storno/);
  }, 60_000);

  it("weist Korrekturen ab, die netto aufheben, auch wenn brutto 1 Cent offen bliebe", async () => {
    // 1,03 netto mit 0,20 USt; drei Korrekturen −0,34 / −0,34 / −0,35 nehmen nur 0,19 USt zurück
    const rechnung = await fest("rechnung", 103);
    await fest("korrektur", -34, rechnung);
    await fest("korrektur", -34, rechnung);
    const dritte = await entwurf("korrektur", -35, rechnung);
    await expect(invoices.finalizeInvoice(actor, dritte.id, kleinunternehmerStand)).rejects.toThrow(/ist ein Storno/);
  }, 60_000);

  it("Fremdwährung: weist eine Korrektur ab, die in der Rechnungswährung unter 0 mindert", async () => {
    // 99,99 USD und −100,00 USD ergeben beim Kurs 1,20 in Euro dieselben Cent; in USD fehlt 0,01
    const rechnung = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, usd(9_999))).id, kleinunternehmerStand);
    const entwurf = await invoices.createDraft(actor, usd(-10_000), { kind: "korrektur", correctsId: rechnung.id });
    await expect(invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand)).rejects.toThrow(/unter 0/);
  }, 60_000);
});
