import type { PaymentPlanRow, SkontoStufe } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Zahlungsziel des Kunden (#2585) auf Rechnungen, die Haben selbst anlegt: aus einem Angebot, als Abschlag, aus einer
 * Auftragsbestätigung, aus Zeiteinträgen und aus einer Vorlage. In den Firmendaten stehen 14 Tage und 1 % in 14 Tagen. Alle Daten sind erfunden.
 */

const HEUTE = "2026-10-05";

describe.skipIf(!testDatabaseUrl)("Rechnung mit dem Zahlungsziel des Kunden (Postgres, #2585)", () => {
  let sql: postgres.Sql;
  let rechnungen: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let leistungen: typeof import("../leistungen/index.ts");
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    leistungen = await import("../leistungen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate recurring_invoices, service_entries, order_confirmations, quote_choices, quote_lines, quotes, quote_number_counters, invoice_lines, invoices,
      invoice_number_counters, journal_lines, journal_entries, contact_versions, contacts, company, order_confirmation_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, payment_term_days, skonto)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 14, '[{"days": 14, "percent": 100}]')`;
  });

  async function kunde(vorgabe: { paymentTermDays?: number | null; skonto?: SkontoStufe[] | null }) {
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
      hourlyRateCents: 9_500,
      ...vorgabe,
    });
    return id;
  }

  const PLAN: PaymentPlanRow[] = [
    { label: "Anzahlung", share: { kind: "prozent", value: 3_000 }, due: "Auftrag" },
    { label: "Schluss", share: { kind: "rest" }, due: "Abnahme" },
  ];

  async function angenommen(contactId: string) {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines: [{ description: "Umbau Lager", quantity: 1_000, unit: "Psch.", unitPrice: 1_000_000, taxRate: 1900 }],
      paymentPlan: PLAN,
    } as never);
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    // Angenommen vor HEUTE; decided_at bleibt am versiegelten Angebot änderbar
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    return quote.id;
  }

  /** Jeder Weg legt für den Kunden einen Entwurf an und gibt dessen ID zurück */
  const WEGE: Record<string, (contactId: string) => Promise<string>> = {
    "Rechnung aus dem Angebot": async (contactId) => (await rechnungen.quoteToInvoice(actor, await angenommen(contactId), HEUTE)).id,
    "Abschlag aus dem Angebot": async (contactId) => (await rechnungen.abschlagFromPlan(actor, await angenommen(contactId), HEUTE, 0, null)).id,
    "Rechnung aus der Auftragsbestätigung": async (contactId) => {
      const quoteId = await angenommen(contactId);
      const { confirmation } = await rechnungen.createOrderConfirmation(actor, { quoteId }, "2026-10-02", { id: crypto.randomUUID() });
      return (await rechnungen.confirmationToInvoice(actor, confirmation.id, HEUTE)).id;
    },
    "Leistungen abrechnen": async (contactId) => {
      const eintrag = await leistungen.createServiceEntry(actor, { contactId, workedOn: "2026-09-02", minutes: 60, description: "Montage" });
      return (await leistungen.billServiceEntries(actor, { contactId, entryIds: [eintrag] }, HEUTE)).invoiceId;
    },
  };

  const konditionen = async (id: string) => (await sql`select payment_term_days, due_date::text, skonto from invoices where id = ${id}`)[0];

  describe.each(Object.keys(WEGE))("%s", (weg) => {
    it("nimmt das Ziel des Kunden und misst sein Skonto daran", async () => {
      const skonto = [
        { days: 14, percent: 300 },
        { days: 30, percent: 200 },
        { days: 45, percent: 100 },
      ];
      const id = await WEGE[weg]!(await kunde({ paymentTermDays: 60, skonto }));
      expect(await konditionen(id)).toEqual({ payment_term_days: 60, due_date: "2026-12-04", skonto });
    });

    it("misst auch das Skonto aus den Firmendaten am kürzeren Ziel des Kunden", async () => {
      // 12.10.2026 ist ein Montag
      expect(await konditionen(await WEGE[weg]!(await kunde({ paymentTermDays: 7 })))).toEqual({ payment_term_days: 7, due_date: "2026-10-12", skonto: [] });
    });

    it("ohne eigenes Ziel gelten die Firmendaten, eine längere Stufe des Kunden entfällt wie bisher", async () => {
      const id = await WEGE[weg]!(await kunde({ skonto: [{ days: 20, percent: 200 }] }));
      expect(await konditionen(id)).toEqual({ payment_term_days: 14, due_date: "2026-10-19", skonto: [] });
    });
  });

  it("verschiebt die Fälligkeit nach dem Ziel des Kunden vom Sonntag auf den Montag", async () => {
    // 62 Tage nach dem 05.10.2026 ist Sonntag, der 06.12.2026
    const id = await WEGE["Leistungen abrechnen"]!(await kunde({ paymentTermDays: 62 }));
    expect(await konditionen(id)).toMatchObject({ payment_term_days: 62, due_date: "2026-12-07" });
  });

  it("eine gespeicherte Vorlage behält ihr Ziel, das Skonto des Kunden wird daran gemessen", async () => {
    const recurring = await import("./recurring.ts");
    const contactId = await kunde({ paymentTermDays: 60, skonto: [14, 30, 45].map((days, i) => ({ days, percent: 300 - i * 100 })) });
    const vorlage = await recurring.createRecurring(actor, {
      name: "Wartung",
      active: true,
      contactId,
      format: "zugferd",
      paymentTermDays: 30,
      note: "",
      taxTreatment: "regulaer",
      exemptionReason: "",
      lines: [{ description: "Wartung", quantity: 1_000, unit: "Psch.", unitPrice: 50_000, taxRate: 1900 }],
      recurrence: "P1M",
      nextDate: HEUTE,
      endDate: HEUTE,
      servicePeriod: "laufend",
      mode: "entwurf",
    });
    expect(await recurring.runDueRecurring(HEUTE, kleinunternehmerStand)).toMatchObject({ created: 1, errors: [] });
    const [rechnung] = await sql`select payment_term_days, skonto from invoices where recurring_id = ${vorlage.id}`;
    expect(rechnung).toEqual({
      payment_term_days: 30,
      skonto: [
        { days: 14, percent: 300 },
        { days: 30, percent: 200 },
      ],
    });
  });
});
