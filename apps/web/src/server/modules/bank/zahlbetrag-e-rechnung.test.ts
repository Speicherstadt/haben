import { computeInvoiceTotals, type Cents } from "@haben/core";
import type { InvoiceDocument } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sepaPosten } from "../../testdaten/test-sepa-posten.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Anzahlung in einer eingehenden E-Rechnung: Überwiesen wird höchstens der Zahlbetrag (BT-115 = BT-112 − BT-113 + BT-114,
 * EN 16931 BR-CO-16), gebucht bleibt der ganze Betrag (BT-112). Alle Rechnungen sind erfunden.
 */

const KONTO_IBAN = "DE89370400440532013000";
const LIEFERANT_IBAN = "DE02120300000000202051";
const FORMATE = ["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const;
const lines = [{ description: "Zaunmaterial", quantity: 1000, unit: "Stk.", unitPrice: 100_000, taxRate: 1900 as const }];
const now = new Date("2026-09-16T08:00:00Z");

/** 1.000,00 € netto, 1.190,00 € brutto */
const rechnung = (format: (typeof FORMATE)[number]): InvoiceDocument => ({
  kind: "rechnung",
  format,
  number: "ZB-1",
  issueDate: "2026-09-15",
  dueDate: "2026-09-29",
  paymentTermDays: 14,
  serviceFrom: "2026-09-14",
  serviceTo: "2026-09-14",
  currency: "EUR",
  seller: {
    name: "Zaunbau Beispiel GmbH",
    strasse: "Musterweg 7",
    plz: "20095",
    ort: "Hamburg",
    land: "DE",
    email: "rechnung@zaunbau.example",
    telefon: "+49 40 1234567",
    ustId: "DE123456788",
    iban: LIEFERANT_IBAN,
  },
  buyer: {
    name: "Testfirma",
    strasse: "Musterstraße 1",
    plz: "93047",
    ort: "Regensburg",
    land: "DE",
    email: "eingang@testfirma.example",
    leitwegId: "04011000-12345-34",
  },
  lines: lines.map((l, i) => ({ ...l, position: i + 1, net: l.unitPrice })),
  totals: computeInvoiceTotals(lines),
  skonto: [{ days: 10, percent: 200 }],
});

const euro = (cents: Cents) => (cents / 100).toFixed(2);

/** Trägt die Anzahlung (BT-113), eine Rundung (BT-114) und den Zahlbetrag (BT-115) in die Summen ein */
function mitAnzahlung(xml: string, { gezahlt = 0, rundung = 0 }: { gezahlt?: Cents; rundung?: Cents }) {
  const zahlbetrag = euro(119_000 - gezahlt + rundung);
  const ubl = xml.replace(
    '<cbc:PayableAmount currencyID="EUR">1190.00</cbc:PayableAmount>',
    `<cbc:PrepaidAmount currencyID="EUR">${euro(gezahlt)}</cbc:PrepaidAmount>` +
      `<cbc:PayableRoundingAmount currencyID="EUR">${euro(rundung)}</cbc:PayableRoundingAmount>` +
      `<cbc:PayableAmount currencyID="EUR">${zahlbetrag}</cbc:PayableAmount>`,
  );
  const cii = ubl.replace(
    "<ram:DuePayableAmount>1190.00</ram:DuePayableAmount>",
    `<ram:TotalPrepaidAmount>${euro(gezahlt)}</ram:TotalPrepaidAmount><ram:DuePayableAmount>${zahlbetrag}</ram:DuePayableAmount>`,
  );
  expect(cii).not.toBe(xml);
  return cii;
}

describe.skipIf(!testDatabaseUrl)("Zahlbetrag einer E-Rechnung mit Anzahlung (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let belege: typeof import("../belege/index.ts");
  let dokumente: typeof import("@haben/dokumente");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    belege = await import("../belege/index.ts");
    dokumente = await import("@haben/dokumente");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_iban_decisions, sepa_transfer_items, sepa_transfers, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, document_amounts, documents, contacts, company cascade`;
    await sql`insert into company (id, name, iban, kontenrahmen) values (1, 'Testfirma', ${KONTO_IBAN}, 'SKR03')`;
  });

  /** Lädt die E-Rechnung hoch, bucht sie mit dem ganzen Betrag und bestätigt ihre IBAN */
  async function gebucht(datei: { bytes: Uint8Array; filename: string }, vorDemBuchen?: (id: string) => Promise<void>) {
    const { id } = await belege.uploadDocument(actor, datei);
    await vorDemBuchen?.(id);
    await belege.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Zaunbau Beispiel GmbH",
        supplierUstId: "DE123456788",
        invoiceNumber: "ZB-1",
        documentDate: "2026-09-15",
        dueDate: "2026-09-29",
        category: "buero",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: 100_000, tax: 19_000 }],
      }),
    );
    await belege.bookDocument(actor, id);
    if (!vorDemBuchen) await bank.decideDocumentIban(actor, id, { wahl: "e-rechnung", kontaktIban: null, rechnungsIban: LIEFERANT_IBAN });
    return id;
  }

  async function xmlMitAnzahlung(
    format: "xrechnung-cii" | "xrechnung-ubl",
    betraege: Parameters<typeof mitAnzahlung>[1],
    vorDemBuchen?: (id: string) => Promise<void>,
  ) {
    const { xml } = await dokumente.buildEInvoice(rechnung(format));
    return gebucht({ bytes: new TextEncoder().encode(mitAnzahlung(xml, betraege)), filename: "ZB-1.xml" }, vorDemBuchen);
  }

  const konto = () => bank.createAccount(actor, { name: "Geschäftskonto", iban: KONTO_IBAN });

  /** Je Betrag eine Abbuchung, im Bankabgleich dem Beleg zugeordnet */
  async function abbuchungen(documentId: string, betraege: Cents[], tag = "2026-09-12") {
    const zeilen = betraege.map(
      (cents, i) => `<Ntry><Amt Ccy="EUR">${euro(cents)}</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${tag}</Dt></BookgDt>
<AcctSvcrRef>BANK-${tag}-${i}</AcctSvcrRef><NtryDtls><TxDtls><RmtInf><Ustrd>Zahlung ${i}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`,
    );
    const bytes = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><GrpHdr><MsgId>T</MsgId><CreDtTm>2026-09-30T06:00:00+02:00</CreDtTm></GrpHdr>
<Stmt><Id>1</Id><CreDtTm>2026-09-30T06:00:00+02:00</CreDtTm><Acct><Id><IBAN>${KONTO_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
${zeilen.join("\n")}</Stmt></BkToCstmrStmt></Document>`);
    await bank.importStatement(actor, { bytes, filename: "auszug.xml" }, null);
    for (const { id, amount } of await sql<{ id: string; amount: string }[]>`select id, amount from bank_transactions where booking_date = ${tag}`)
      await bank.allocate(actor, { kind: "document", transactionId: id, documentId, amount: Number(amount) });
  }

  it.each(["xrechnung-cii", "xrechnung-ubl"] as const)(
    "%s, 500,00 € angezahlt: SEPA-Datei und GiroCode über 690,00 € mit Aufstellung, offen bleiben 1.190,00 €",
    async (format) => {
      const id = await xmlMitAnzahlung(format, { gezahlt: 50_000 });
      const { id: bankAccountId } = await konto();
      const datei = await bank.createSepaTransfer(actor, { bankAccountId, executionDate: "2026-09-17", items: [await sepaPosten(id)] }, now);
      expect((await bank.sepaTransferFile(datei.id))!.xml).toContain('<InstdAmt Ccy="EUR">690.00</InstdAmt>');

      const [c] = await bank.transferCandidates([id]);
      expect(c).toMatchObject({ open: 119_000, zahlbetrag: 69_000, problem: null });
      expect(c!.aufstellung).toEqual({ gesamt: 119_000, gezahlt: 50_000, rest: 69_000 });
      const code = await bank.belegGirocode(id, "2026-09-16");
      // Skonto ohne Grundwert rechnet vom Zahlbetrag (BT-115): 2 % von 690,00 €
      expect(code!.varianten.map((v) => v.amount)).toEqual([69_000, 67_620]);
      expect(code!.aufstellung).toEqual(c!.aufstellung);
      // Gebucht wird nichts anders: Der Beleg ist mit dem ganzen Betrag offen
      expect((await bank.openItems()).map((i) => Math.abs(i.open))).toEqual([119_000]);
    },
    60_000,
  );

  it("ist die Anzahlung zugeordnet, stimmen offener Betrag und Zahlbetrag überein und die Aufstellung entfällt", async () => {
    const id = await xmlMitAnzahlung("xrechnung-ubl", { gezahlt: 50_000 });
    await konto();
    await abbuchungen(id, [50_000]);
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 69_000, zahlbetrag: 69_000, aufstellung: null, problem: null });
  }, 60_000);

  it("ist der Restbetrag bezahlt und zugeordnet, die Anzahlung aber nicht, wird sie nicht noch einmal überwiesen", async () => {
    const id = await xmlMitAnzahlung("xrechnung-ubl", { gezahlt: 50_000 });
    const { id: bankAccountId } = await konto();
    await abbuchungen(id, [69_000], "2026-09-18");
    const problem = "Der Restbetrag der E-Rechnung ist schon bezahlt: im Bankabgleich prüfen, ob die Anzahlung zugeordnet ist";
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 50_000, zahlbetrag: 0, aufstellung: null, problem });
    expect(await bank.belegGirocode(id, "2026-09-18")).toMatchObject({ problem, varianten: [] });
    await expect(bank.createSepaTransfer(actor, { bankAccountId, executionDate: "2026-09-18", items: [await sepaPosten(id)] }, now)).rejects.toThrow(problem);
  }, 60_000);

  // Anzahlung vor der Rechnung vom 15.09., Restbetrag danach; aufstellung null heißt: offen ist genau der Zahlbetrag
  it.each([
    { fall: "ein Teil des Rests zählt auf den Zahlbetrag", vorher: [], danach: [30_000], open: 89_000, zahlbetrag: 39_000 },
    { fall: "ein Teil der Anzahlung nicht", vorher: [30_000], danach: [], open: 89_000, zahlbetrag: 69_000 },
    { fall: "Anzahlung in zwei Teilen und ein Teil des Rests", vorher: [30_000, 20_000], danach: [10_000], open: 59_000, zahlbetrag: 59_000 },
    { fall: "Anzahlung erst nach der Rechnung gebucht", vorher: [], danach: [50_000], open: 69_000, zahlbetrag: 69_000 },
    { fall: "mehr als die Hälfte angezahlt, erst nach der Rechnung gebucht", gezahlt: 71_400, vorher: [], danach: [71_400], open: 47_600, zahlbetrag: 47_600 },
    { fall: "Rest vor dem Belegdatum bezahlt", vorher: [69_000], danach: [], open: 50_000, zahlbetrag: 0 },
    { fall: "halb angezahlt, Anzahlung zugeordnet", gezahlt: 59_500, vorher: [59_500], danach: [], open: 59_500, zahlbetrag: 59_500 },
    { fall: "halb angezahlt, Rest bezahlt", gezahlt: 59_500, vorher: [], danach: [59_500], open: 59_500, zahlbetrag: 0 },
    { fall: "abgerundet, Anzahlung zugeordnet", rundung: -4, vorher: [50_000], danach: [], open: 69_000, zahlbetrag: 68_996 },
    { fall: "aufgerundet, Anzahlung zugeordnet", rundung: 4, vorher: [50_000], danach: [], open: 69_000, zahlbetrag: 69_000 },
  ])(
    "Teilzahlungen: $fall",
    async ({ gezahlt = 50_000, rundung = 0, vorher, danach, open, zahlbetrag }) => {
      const id = await xmlMitAnzahlung("xrechnung-ubl", { gezahlt, rundung });
      await konto();
      if (vorher.length > 0) await abbuchungen(id, vorher);
      if (danach.length > 0) await abbuchungen(id, danach, "2026-09-18");
      const [c] = await bank.transferCandidates([id]);
      expect(c).toMatchObject({ open, zahlbetrag, problemImBankabgleich: zahlbetrag === 0 });
      const rest = zahlbetrag === 0 || zahlbetrag === open ? null : { gesamt: 119_000, gezahlt: 119_000 - zahlbetrag, rest: zahlbetrag };
      expect(c!.aufstellung).toEqual(rest);
    },
    60_000,
  );

  it("aufgehobene Zuordnung der Anzahlung zählt nicht mehr: Der bezahlte Rest wird nicht noch einmal überwiesen", async () => {
    const id = await xmlMitAnzahlung("xrechnung-ubl", { gezahlt: 50_000 });
    await konto();
    await abbuchungen(id, [50_000]);
    await abbuchungen(id, [69_000], "2026-09-18");
    const [anzahlung] = await sql`select id from allocations where amount = -50000`;
    await bank.reverseAllocation(actor, anzahlung!.id as string);
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 50_000, zahlbetrag: 0 });
  }, 60_000);

  it("Skonto rechnet auch in der SEPA-Datei vom Zahlbetrag und mindert ihn nach dem Ausbuchen", async () => {
    const id = await xmlMitAnzahlung("xrechnung-ubl", { gezahlt: 50_000 });
    const { id: bankAccountId } = await konto();
    const datei = await bank.createSepaTransfer(actor, { bankAccountId, executionDate: "2026-09-17", items: [await sepaPosten(id, true)] }, now);
    expect((await bank.sepaTransferFile(datei.id))!.xml).toContain('<InstdAmt Ccy="EUR">676.20</InstdAmt>');
    await abbuchungen(id, [67_620], "2026-09-17");
    await bank.writeOff(actor, { kind: "skontoErhalten", documentId: id, date: "2026-09-17", amount: -1_380 });
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 50_000, zahlbetrag: 0 });
  }, 60_000);

  it("nur gerundet und bezahlt: Der Grund verlangt keine Anzahlung, die es nicht gibt", async () => {
    const id = await xmlMitAnzahlung("xrechnung-ubl", { rundung: -4 });
    await konto();
    await abbuchungen(id, [118_996], "2026-09-18");
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 4, zahlbetrag: 0, problem: "Laut E-Rechnung ist nichts mehr zu zahlen" });
  }, 60_000);

  it("Fremdwährung: Die Beträge der E-Rechnung stehen nicht in Euro und zählen nicht", async () => {
    const id = await xmlMitAnzahlung("xrechnung-ubl", { gezahlt: 50_000 }, async (beleg) => {
      await sql`update documents set extraction = jsonb_set(extraction, '{currency}', '"GBP"') where id = ${beleg}`;
    });
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 119_000, zahlbetrag: 119_000, aufstellung: null });
  }, 60_000);

  it.each(FORMATE)(
    "%s, schon ganz bezahlt (Zahlbetrag 0,00 €): weder SEPA-Datei noch GiroCode, der Grund steht dabei",
    async (format) => {
      const { xml, pdf } = await dokumente.buildEInvoice({ ...rechnung(format), skonto: [], paidPayment: { paidVia: "Karte", paidOn: "2026-09-15" } });
      const id = (
        await belege.uploadDocument(
          actor,
          format === "zugferd" ? { bytes: pdf, filename: "ZB-1.pdf" } : { bytes: new TextEncoder().encode(xml), filename: "ZB-1.xml" },
        )
      ).id;
      const lieferant = await sql`insert into contacts (name, iban, is_supplier) values ('Zaunbau Beispiel GmbH', ${LIEFERANT_IBAN}, true) returning id`;
      await belege.updateDocument(
        actor,
        id,
        mitKontierung({
          supplierName: "Zaunbau Beispiel GmbH",
          supplierUstId: "DE123456788",
          supplierContactId: lieferant[0]!.id as string,
          invoiceNumber: "ZB-1",
          documentDate: "2026-09-15",
          dueDate: null,
          category: "buero",
          payment: "bank",
          note: "",
          amounts: [{ taxRate: 1900, net: 100_000, tax: 19_000 }],
        }),
      );
      await belege.bookDocument(actor, id);
      const problem = "Laut E-Rechnung ist nichts mehr zu zahlen: die geleistete Zahlung im Bankabgleich zuordnen";
      expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 119_000, zahlbetrag: 0, problem });
      expect(await bank.belegGirocode(id, "2026-09-16")).toMatchObject({ problem, varianten: [] });
      const { id: bankAccountId } = await konto();
      await expect(bank.createSepaTransfer(actor, { bankAccountId, executionDate: "2026-09-17", items: [await sepaPosten(id)] }, now)).rejects.toThrow(problem);
    },
    60_000,
  );

  it("Rundung (BT-114): abgerundet gilt der Zahlbetrag, aufgerundet höchstens der offene Betrag", async () => {
    const ab = await xmlMitAnzahlung("xrechnung-ubl", { rundung: -4 });
    expect((await bank.transferCandidates([ab]))[0]).toMatchObject({
      open: 119_000,
      zahlbetrag: 118_996,
      // Kein „Bereits gezahlt 0,04 €“: Gezahlt ist nichts
      aufstellung: { gesamt: 119_000, gezahlt: null, rest: 118_996 },
    });
    await leeren(sql)`truncate document_iban_decisions, journal_lines, journal_entries, document_amounts, documents cascade`;
    const auf = await xmlMitAnzahlung("xrechnung-ubl", { rundung: 4 });
    expect((await bank.transferCandidates([auf]))[0]).toMatchObject({ open: 119_000, zahlbetrag: 119_000, aufstellung: null });
  }, 60_000);

  it("ohne Anzahlung und ohne E-Rechnung bleibt der offene Betrag", async () => {
    const { xml } = await dokumente.buildEInvoice(rechnung("xrechnung-ubl"));
    const id = await gebucht({ bytes: new TextEncoder().encode(xml), filename: "ZB-1.xml" });
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 119_000, zahlbetrag: 119_000, aufstellung: null });
  }, 60_000);

  it("Beleg von Hand erfasst: Reste einer Auslesung zählen nicht als Zahlbetrag", async () => {
    const id = await gebucht({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]), filename: "foto.jpg" }, async (beleg) => {
      await sql`update documents set extracted_by = 'manuell', extraction = '{"currency": "EUR", "gross": 119000, "duePayable": 100}'::jsonb where id = ${beleg}`;
    });
    expect((await bank.transferCandidates([id]))[0]).toMatchObject({ open: 119_000, zahlbetrag: 119_000, aufstellung: null });
  }, 60_000);
});
