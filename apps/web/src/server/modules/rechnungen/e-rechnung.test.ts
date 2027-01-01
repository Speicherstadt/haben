import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pdfWithXml } from "../../test-pdf.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

// Die E-Rechnung zeigt Haben nur bei Rechnungen aus einem Fremdsystem, allein aus dem abgelegten XML (#3902)
describe.skipIf(!testDatabaseUrl)("E-Rechnung einer übernommenen Rechnung (Postgres, #3902)", () => {
  let foreign: typeof import("./fremdrechnung.ts");
  let modul: typeof import("./e-rechnung.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const xml = readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8");

  beforeAll(async () => {
    sql = await setupTestDb();
    foreign = await import("./fremdrechnung.ts");
    modul = await import("./e-rechnung.ts");
    bank = await import("../bank/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company, bank_accounts, bank_imports, bank_transactions, allocations cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'soll', 'SKR03', 14, '[]'::jsonb)`;
  });

  async function uebernehmen(original: string | null) {
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Bäckerei Kranz",
      strasse: "Marktplatz 3",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const bytes = original ? await pdfWithXml(original) : new TextEncoder().encode("%PDF-1.7\n");
    const angaben = { number: "FA-1", issueDate: "2026-09-25", dueDate: "2026-10-09", contactId: id, taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }] };
    const invoice = await foreign.adoptForeignInvoice(actor, angaben, bytes, kleinunternehmerStand, original);
    return invoice.id;
  }

  it("zeigt die Darstellung aus dem gespeicherten XML und gibt seine Anhänge heraus", async () => {
    const id = await uebernehmen(xml);
    const ergebnis = await modul.rechnungERechnung(id);
    expect(ergebnis.art).toBe("ansicht");
    expect(JSON.stringify(ergebnis)).toContain("Netzwerk Hosting GmbH");
    expect(await modul.rechnungERechnungAnhang(id, 99)).toBeNull();
  });

  it("liest ein gespeichertes XML, dessen Kopf eine andere Kodierung nennt, ohne die Umlaute zu verdrehen", async () => {
    // Gespeichert ist schon der dekodierte Text; die Angabe im Kopf gilt nur für die Bytes des Originals
    const id = await uebernehmen(xml.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"').replace("Netzwerk Hosting GmbH", "Bäckerei Müßig"));
    expect(JSON.stringify(await modul.rechnungERechnung(id))).toContain("Bäckerei Müßig");
  });

  it("liest auch ein XML, dessen Original in UTF-16 vorlag", async () => {
    const id = await uebernehmen(xml.replace('encoding="UTF-8"', 'encoding="UTF-16"'));
    expect((await modul.rechnungERechnung(id)).art).toBe("ansicht");
  });

  it("zeigt nichts ohne XML und nichts bei einer Rechnung, die Haben selbst geschrieben hat", async () => {
    const ohne = await uebernehmen(null);
    expect(await modul.rechnungERechnung(ohne)).toEqual({ art: "keine" });
    const [eigene] = await sql`insert into invoices (contact_id, issue_date, due_date, xml)
      select contact_id, issue_date, due_date, ${xml} from invoices limit 1 returning id`;
    expect(await modul.rechnungERechnung(eigene!.id)).toEqual({ art: "keine" });
    expect(await modul.rechnungERechnungAnhang(eigene!.id, 0)).toBeNull();
  });

  it("sagt der Bankseite, welche zugeordnete Rechnung übernommen ist: nur dort steht die E-Rechnung", async () => {
    const id = await uebernehmen(xml);
    const [eigene] = await sql`insert into invoices (contact_id, issue_date, due_date)
      select contact_id, issue_date, due_date from invoices limit 1 returning id`;
    const [konto] = await sql`insert into bank_accounts (name, iban) values ('Konto', 'DE89370400440532013000') returning id`;
    const [abruf] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto!.id}, 'x.csv', 'x', 'csv', 1, 0) returning id`;
    const [umsatz] = await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, dedup_hash)
      values (${konto!.id}, ${abruf!.id}, '2026-09-26', 11900, 'EUR', 'x') returning id`;
    await sql`insert into allocations (transaction_id, kind, invoice_id, amount, date) values
      (${umsatz!.id}, 'invoice', ${id}, 100, '2026-09-26'), (${umsatz!.id}, 'invoice', ${eigene!.id}, 100, '2026-09-26')`;
    const zuordnungen = (await bank.transactionDetail(umsatz!.id))!.allocations;
    expect(Object.fromEntries(zuordnungen.map((z) => [z.invoiceId, z.invoiceUebernommen]))).toEqual({ [id]: true, [eigene!.id]: false });
  });
});
