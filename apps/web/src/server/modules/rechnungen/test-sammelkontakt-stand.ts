import type postgres from "postgres";
import { leeren } from "../../test-db.ts";

/** Firma und ein Kontakt auf leerer Datenbank für die Tests zum Sammelkontakt; gibt die Id des Kontakts zurück */
export async function sammelkontaktStand(
  sql: postgres.Sql,
  actor: string,
  p: { kontenrahmen: "SKR03" | "SKR04"; versteuerung: "ist" | "soll"; isSammelkontakt?: boolean; name?: string; email?: string },
): Promise<string> {
  const { createContact } = await import("../stammdaten/index.ts");
  await leeren(sql)`truncate write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
    invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
  await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                 payment_term_days, skonto)
    values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
            'DE123456789', 'BE', 'DE89370400440532013000', ${p.versteuerung}, ${p.kontenrahmen}, 14, '[]'::jsonb)`;
  const { id } = await createContact(actor, {
    kundennummer: "",
    name: p.name ?? "Webshop-Kunden",
    strasse: "Am Markt 1",
    plz: "93047",
    ort: "Regensburg",
    land: "DE",
    email: p.email ?? "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
    isSammelkontakt: p.isSammelkontakt ?? true,
  });
  return id;
}
