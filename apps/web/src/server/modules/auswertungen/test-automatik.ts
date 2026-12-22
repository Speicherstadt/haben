/*
 * Firma und festgeschriebene Rechnungen für die Tests der Automatik an Zahlungsdienstleistern (auto-zuordnung.ts, #3714):
 * in bank/ und bei den Abrufen von PayPal, Etsy und Amazon. Rechnungen vom 25.09.2026 mit 19 %, Kunde und Nummern erfunden.
 */

import type postgres from "postgres";
import { leeren } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

const actor = "test-user";

export async function testfirma(sql: postgres.Sql, kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "soll"): Promise<void> {
  await leeren(sql)`truncate write_offs, allocations, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters,
    contact_versions, contacts, company, vat_returns, annual_submissions, year_closings cascade`;
  await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                 payment_term_days)
    values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
            'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 14)`;
}

export async function testkunde(name = "Nordwerk Software GmbH"): Promise<string> {
  const { createContact } = await import("../stammdaten/index.ts");
  const { id } = await createContact(actor, {
    kundennummer: "",
    name,
    strasse: "Hafenstraße 5",
    plz: "20457",
    ort: "Hamburg",
    land: "DE",
    email: "buchhaltung@nordwerk.example",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
  });
  return id;
}

/** Festgeschriebene Rechnung über `netto` Cent (50.000 sind 595,00 € brutto) mit der Bestellnummer des Kunden */
export async function testrechnung(contactId: string, { bestellnummer = "", netto = 50_000 }: { bestellnummer?: string; netto?: number } = {}) {
  const { createDraft, finalizeInvoice, newDraftDefaults } = await import("../rechnungen/index.ts");
  const draft = await createDraft(actor, {
    ...(await newDraftDefaults("2026-09-25")),
    contactId,
    skonto: [],
    buyerOrderReference: bestellnummer,
    lines: [{ description: "Bestellte Ware", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900 }],
  });
  return finalizeInvoice(actor, draft.id, kleinunternehmerStand);
}
