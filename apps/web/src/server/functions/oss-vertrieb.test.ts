import type { TaxTreatment } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { kleinunternehmerStand } from "../modules/auswertungen/test-umsatz-stand.ts";

vi.mock("@tanstack/react-start", async (orig) => {
  const chain = {
    middleware: () => chain,
    validator: () => chain,
    inputValidator: () => chain,
    server: () => chain,
    client: () => chain,
    handler: (h: unknown) => h,
  };
  return { ...(await orig<object>()), createServerFn: () => chain };
});

// biome-ignore lint/suspicious/noExplicitAny: Stichproben
type Fn = (a: { data: unknown; context: unknown }) => Promise<any>;
const context = { user: { id: "vertrieb-user", role: "vertrieb", name: "V" } };
const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("One-Stop-Shop: Rolle Vertrieb und Wechsel der Behandlung (#3657)", { timeout: 60_000 }, () => {
  let sql: postgres.Sql;
  let invoices: typeof import("../modules/rechnungen/index.ts");
  let fns: typeof import("./invoices.ts");
  let contactId: string;
  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("../modules/rechnungen/index.ts");
    fns = await import("./invoices.ts");
  }, 120_000);
  afterAll(async () => void (await sql?.end()));
  beforeEach(async () => {
    const contacts = await import("../modules/stammdaten/contacts.ts");
    await leeren(
      sql,
    )`truncate journal_lines, journal_entries, invoice_taxes, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, oss_seit, oss_ohne_schwelle)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'r@example.com', '+49 941 1', '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'soll', 'SKR03', '2026-07-01', false)`;
    contactId = (
      await contacts.createContact(actor, {
        kundennummer: "",
        name: "Leopold Beispiel",
        strasse: "Musterring 4",
        plz: "1010",
        ort: "Wien",
        land: "AT",
        email: "l@example.com",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;
  });

  const eingabe = (taxTreatment: TaxTreatment, taxRate: number, netto: number) => ({
    contactId,
    issueDate: "2026-09-20",
    serviceFrom: "2026-09-20",
    serviceTo: "2026-09-20",
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    taxTreatment,
    taxDetails: {
      exemption: null,
      ancillary: null,
      assetDisposal: false,
      foreignPlace: taxTreatment === "regulaer" ? null : { country: "AT", noForeignVat: false },
      ...(taxTreatment === "regulaer" ? { euConsumer: { isPrivateCustomer: true, supplyKind: "electronic_or_distance" as const } } : {}),
    },
    lines: [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: netto, taxRate }],
  });
  const final = async (t: TaxTreatment, satz: number, netto: number) =>
    invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, eingabe(t, satz, netto))).id, kleinunternehmerStand);

  it("verrät „vertrieb“ über die Hinweise am eigenen Entwurf nicht die Umsatzsumme zur EU-Schwelle", async () => {
    await final("regulaer", 1900, 345_678);
    const saved = await (fns.saveInvoiceDraft as unknown as Fn)({ data: { id: null, draft: eingabe("oss_lieferung", 2000, 100) }, context });
    const sperrt = async (netto: number) => {
      await (fns.saveInvoiceDraft as unknown as Fn)({ data: { id: saved.id, draft: eingabe("oss_lieferung", 2000, netto) }, context });
      const detail = await (fns.getInvoiceDetail as unknown as Fn)({ data: saved.id, context });
      expect(detail.kontext.oss.stand).toEqual([]); // hier hält der Schutz
      return (detail.issues as string[]).some((i) => i.includes("Unter der Schwelle"));
    };
    let [unten, oben, anfragen] = [1, 1_000_001, 0];
    while (unten < oben) {
      const mitte = Math.floor((unten + oben) / 2);
      anfragen++;
      if (await sperrt(mitte)) unten = mitte + 1;
      else oben = mitte;
    }
    expect({ erraten: 1_000_001 - unten, anfragen }).not.toMatchObject({ erraten: 345_678 });
    const { issues } = await (fns.getInvoiceDetail as unknown as Fn)({ data: saved.id, context });
    expect(issues).toContainEqual(expect.stringContaining("prüft Haben beim Festschreiben"));
  });

  it("ein Satz des One-Stop-Shops übersteht den Wechsel zu regulär nicht bis zum Festschreiben", async () => {
    const id = (await invoices.createDraft(actor, eingabe("oss_lieferung", 2000, 2_000_000))).id;
    expect(await invoices.finalizeIssues(id)).toEqual([]);
    // Wie ein PATCH nur mit taxTreatment, dessen Positionen gleichzeitig geändert wurden
    await invoices.updateDraft(actor, id, eingabe("regulaer", 1900, 2_000_000), undefined, "beibehalten");
    expect(await invoices.finalizeIssues(id)).not.toEqual([]);
  });
});
