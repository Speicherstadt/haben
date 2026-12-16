import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { AdvanceReceivables } from "@haben/core";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

const summary = ({ receivables, requests, unbilled, netAdvances }: AdvanceReceivables) => ({ receivables, requests, unbilled, netAdvances });

describe.skipIf(!testDatabaseUrl)("Neues Anzahlungsverfahren zum historischen Stichtag (Postgres)", () => {
  let sql: postgres.Sql;
  let invoices: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let reader: typeof import("./advance-receivables.ts")["advanceReceivablesAt"];
  let contactId: string;
  const actor = "advance-receivables-test";

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    bank = await import("../bank/index.ts");
    ({ advanceReceivablesAt: reader } = await import("./advance-receivables.ts"));
  });
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate seals, audit_log, company, invoices, invoice_number_counters, contacts, journal_entries, bank_accounts, cash_entries cascade`;
    await sql`insert into company (id,name,strasse,plz,ort,email,telefon,steuernummer,bundesland,iban,kontenrahmen,versteuerung,rechtsform)
      values (1,'Muster GmbH','Musterstraße 1','93047','Regensburg','rechnung@example.com','0941 1','198/113/10010','BY',
        'DE89370400440532013000','SKR03','soll','gmbh')`;
    const contacts = await import("../stammdaten/index.ts");
    contactId = (
      await contacts.createContact(actor, {
        kundennummer: "",
        name: "Musterkunde GmbH",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "rechnung@example.org",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;
  });

  async function advance() {
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2025-12-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      variant: "abschlag",
      advanceType: "anzahlung",
      lines: [{ description: "Anzahlung vor Leistung", quantity: 1000, unit: "Psch.", unitPrice: 30_000, taxRate: 1900 }],
    });
    return invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }
  async function finalInvoice(advanceId: string, issueDate: string) {
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate,
      serviceFrom: "2026-01-20",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      variant: "schluss",
      deducts: [advanceId],
      lines: [{ description: "Gesamtleistung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
    });
    return invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  // #2587: Der Zahlungsbetrag kommt aus einer bigint-Spalte. Die gespeicherten Nettoanteile der Teilzahlungen müssen
  // gelten; rechnet der Leser anteilig nach, steht ein Cent zu viel in den erhaltenen Anzahlungen (11267+11266+11267).
  it("nimmt den gespeicherten Nettoanteil der Teilzahlungen, nicht die anteilige Rundung", async () => {
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2025-12-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      variant: "abschlag",
      advanceType: "anzahlung",
      lines: [{ description: "Anzahlung vor Leistung", quantity: 1000, unit: "Psch.", unitPrice: 10_000, taxRate: 1900 }],
    });
    const invoice = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    // 3.967 + 3.967 + 3.966 = 11.900; anteilig gerechnet ergäbe jede Rate 3.334 Cent netto, zusammen einen Cent zu viel
    for (const [date, amount] of [
      ["2026-01-05", 3967],
      ["2026-01-06", 3967],
      ["2026-01-07", 3966],
    ] as const)
      await bank.createCashInvoiceEntry(actor, { invoiceId: invoice.id, date, amount }, "2026-01-10");
    const gespeichert = await sql<{ net: number }[]>`
      select sum((share ->> 'base')::int)::int as net
        from cash_entries, jsonb_array_elements(tax_shares) share
       where invoice_id = ${invoice.id}`;
    const stand = await reader("2026-01-10");
    expect(summary(stand).netAdvances).toBe(10_000);
    expect(summary(stand).netAdvances).toBe(gespeichert[0]!.net);
  });

  it("führt eine neue unbezahlte Anforderung auch ohne irgendeine Journalbuchung im eigenen Umfang", async () => {
    const invoice = await advance();
    expect(await sql`select id from journal_entries`).toEqual([]);
    const stand = await reader("2025-12-31");
    expect(summary(stand)).toEqual({ receivables: 0, requests: 35_700, unbilled: 0, netAdvances: 0 });
    expect(stand.invoiceIds).toContain(invoice.id);
    expect(stand.positions).toMatchObject([{ id: invoice.id, party: "Musterkunde GmbH", kind: "request", open: 35_700 }]);
    const reports = await import("../auswertungen/index.ts");
    expect(await reports.openPositions("2025-12-31")).toMatchObject({
      receivables: [],
      receivablesTotal: 0,
      advanceRequests: [{ id: invoice.id, open: 35_700 }],
      advanceRequestsTotal: 35_700,
    });
  });

  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)("%s/%s: Zahlungsdatum, Leistung und Papierersatz bleiben über fünf Stichtage getrennt", async (frame, mode) => {
    await sql`update company set kontenrahmen=${frame}, versteuerung=${mode}`;
    const a = await advance();
    // Heute zugeordnet, aber tatsächlicher Zufluss im alten Dezember. Nicht created_at als Zahlungsdatum lesen.
    await bank.createCashInvoiceEntry(actor, { invoiceId: a.id, date: "2025-12-12", amount: 11_900 }, "2026-04-20");
    const f = await finalInvoice(a.id, "2026-01-20");
    await bank.createCashInvoiceEntry(actor, { invoiceId: f.id, date: "2026-01-25", amount: 10_000 }, "2026-04-20");
    await invoices.cancelInvoice(actor, f.id, "2026-02-12");
    const r = await finalInvoice(a.id, "2026-03-12");
    await bank.createCashInvoiceEntry(actor, { invoiceId: r.id, date: "2026-04-20", amount: 73_300 }, "2026-04-20");
    const unchanged = await sql`select * from cash_entries order by number`;
    const stands = await Promise.all(["2025-12-31", "2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"].map((day) => reader(day)));
    expect(stands.map(summary)).toEqual([
      { receivables: 0, requests: 23_800, unbilled: 0, netAdvances: 10_000 },
      { receivables: 97_100, requests: 0, unbilled: 0, netAdvances: 0 },
      { receivables: 97_100, requests: 0, unbilled: 73_300, netAdvances: 0 },
      { receivables: 97_100, requests: 0, unbilled: 0, netAdvances: 0 },
      { receivables: 23_800, requests: 0, unbilled: 0, netAdvances: 0 },
    ]);
    expect(stands[2]!.positions.find((p) => p.originId === f.id)).toMatchObject({ id: f.id, kind: "unbilled", dueDate: "2026-02-03", open: 73_300 });
    expect(stands[3]!.positions.find((p) => p.originId === f.id)).toMatchObject({ id: r.id, kind: "receivable", dueDate: "2026-03-26", open: 73_300 });
    const reports = await import("../auswertungen/index.ts");
    expect(await reports.openPositions("2026-02-28")).toMatchObject({
      receivables: [{ id: a.id, open: 23_800 }],
      receivablesTotal: 97_100,
      unbilledReceivables: [{ id: f.id, open: 73_300 }],
      unbilledReceivablesTotal: 73_300,
      advanceRequests: [],
      advanceRequestsTotal: 0,
    });
    expect(await sql`select * from cash_entries order by number`).toEqual(unchanged);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
  });

  it("übernimmt Zahlungen und offenen Posten erst im festgeschriebenen normalen Ersatz", async () => {
    const draftInput = {
      contactId,
      serviceFrom: "2026-01-20",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd" as const,
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 as const }],
    };
    const originalDraft = await invoices.createDraft(actor, { ...draftInput, issueDate: "2026-01-20" });
    const original = await invoices.finalizeInvoice(actor, originalDraft.id, kleinunternehmerStand);
    const part = await bank.createCashInvoiceEntry(actor, { invoiceId: original.id, date: "2026-01-25", amount: 11_900 }, "2026-04-20");
    const storno = await invoices.cancelInvoice(actor, original.id, "2026-02-12");
    const ersatzDraft = await invoices.createDraft(actor, { ...draftInput, issueDate: "2026-03-12", replacesInvoiceId: original.id });
    expect(await invoices.listInvoices("2026-03-12", storno.id)).toMatchObject([{ id: storno.id, open: -11_900 }]);

    const ersatz = await invoices.finalizeInvoice(actor, ersatzDraft.id, kleinunternehmerStand);
    expect(await invoices.listInvoices("2026-03-12", storno.id)).toMatchObject([{ id: storno.id, open: 0 }]);
    expect(await invoices.listInvoices("2026-03-12", storno.id, undefined, "2026-03-11")).toMatchObject([{ id: storno.id, open: 0 }]);
    expect((await reader("2026-02-28")).positions).toMatchObject([{ id: original.id, open: 107_100, kind: "unbilled" }]);
    expect(await invoices.listInvoices("2026-03-12", ersatz.id)).toMatchObject([{ id: ersatz.id, paid: 11_900, open: 107_100 }]);
    expect((await bank.openItems()).map(({ id, open }) => ({ id, open }))).toEqual([{ id: ersatz.id, open: 107_100 }]);
    expect((await reader("2026-03-31")).positions).toMatchObject([{ id: ersatz.id, originId: original.id, open: 107_100, kind: "receivable" }]);

    const rest = await bank.createCashInvoiceEntry(actor, { invoiceId: ersatz.id, date: "2026-04-20", amount: 107_100 }, "2026-04-20");
    expect((await bank.invoicePaymentList(original.id)).map(({ id }) => id)).toEqual([part.id]);
    expect((await bank.invoicePaymentList(ersatz.id)).map(({ id }) => id)).toEqual([part.id, rest.id]);
    expect(await sql`select id, invoice_id from cash_entries order by date`).toEqual([
      { id: part.id, invoice_id: original.id },
      { id: rest.id, invoice_id: ersatz.id },
    ]);
    expect((await reader("2026-04-30")).positions).toEqual([]);
  }, 30_000);

  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)(
    "%s/%s: Kleinunternehmer zählt eine Anzahlung im Zahlungsjahr genau einmal",
    async (frame, mode) => {
      await sql`update company set kontenrahmen = ${frame}, versteuerung = ${mode}, kleinunternehmer = true`;
      const draft = await invoices.createDraft(actor, {
        contactId,
        issueDate: "2025-12-01",
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        variant: "abschlag",
        advanceType: "anzahlung",
        taxTreatment: "kleinunternehmer",
        lines: [{ description: "Anzahlung vor Leistung", quantity: 1000, unit: "Psch.", unitPrice: 300_000, taxRate: 0 }],
      });
      const a = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
      const { vereinnahmterUmsatz } = await import("../auswertungen/kleinunternehmer.ts");
      expect(await vereinnahmterUmsatz("2025-12-11")).toMatchObject({ netto: 0 });
      await bank.createCashInvoiceEntry(actor, { invoiceId: a.id, date: "2025-12-12", amount: 100_000 }, "2026-04-20");
      const nachZahlung = await vereinnahmterUmsatz("2025-12-31");

      const schluss = await invoices.createDraft(actor, {
        contactId,
        issueDate: "2026-01-20",
        serviceFrom: "2026-01-20",
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        variant: "schluss",
        taxTreatment: "kleinunternehmer",
        deducts: [a.id],
        lines: [{ description: "Gesamtleistung", quantity: 1000, unit: "Psch.", unitPrice: 500_000, taxRate: 0 }],
      });
      const final = await invoices.finalizeInvoice(actor, schluss.id, kleinunternehmerStand);
      const nachSchluss = await vereinnahmterUmsatz("2025-12-31");
      const folgejahr = await vereinnahmterUmsatz("2026-01-31");
      expect([nachZahlung.netto, nachSchluss.netto, folgejahr.netto]).toEqual([100_000, 100_000, 0]);
      expect(final.gross).toBe(200_000);
      await bank.createCashInvoiceEntry(actor, { invoiceId: final.id, date: "2026-01-25", amount: final.gross }, "2026-04-20");
      expect(await vereinnahmterUmsatz("2026-01-31")).toMatchObject({ netto: 200_000 });
      const rest = await bank.createCashInvoiceEntry(actor, { invoiceId: a.id, date: "2026-01-26", amount: 200_000 }, "2026-04-20");
      expect(await vereinnahmterUmsatz("2026-01-31")).toMatchObject({ netto: 400_000 });
      await bank.reverseCashEntry(actor, rest.id, "2026-02-01");
      expect(await vereinnahmterUmsatz("2026-02-01")).toMatchObject({ netto: 200_000 });
      expect(await vereinnahmterUmsatz("2025-12-31")).toMatchObject({ netto: 100_000 });
    },
    30_000,
  );

  it("Einzelunternehmen und deren bestehender Erlösweg werden nicht zum neuen Bilanzverfahren erklärt", async () => {
    await sql`update company set rechtsform='einzelunternehmen'`;
    const invoice = await advance();
    expect(invoice.advanceAccounting).toBeNull();
    expect(await reader("2025-12-31")).toEqual({ positions: [], invoiceIds: [], receivables: 0, requests: 0, unbilled: 0, netAdvances: 0 });
  });
});
