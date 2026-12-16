import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Mehrere Kunden in einem Durchgang abrechnen (#2552): je Kunde ein Entwurf, genau wie Abrechnen je Kunde. Ein Kunde, bei
 * dem es nicht geht, steht mit Grund im Ergebnis, die übrigen Entwürfe entstehen trotzdem. Alle Daten sind erfunden.
 */

describe.skipIf(!testDatabaseUrl)("Mehrere Kunden abrechnen (Postgres, #2552)", () => {
  let sql: postgres.Sql;
  let entries: typeof import("./service-entries.ts");
  let abrechnen: typeof import("./abrechnen.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  const actor = "test-user";
  const heute = "2026-04-01";

  beforeAll(async () => {
    sql = await setupTestDb();
    entries = await import("./service-entries.ts");
    abrechnen = await import("./abrechnen.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function leer() {
    await leeren(
      sql,
    )`truncate service_entries, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
  }

  beforeEach(leer);

  async function neuerKunde(name: string, rateCents: number | null) {
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name,
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "buchhaltung@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    await sql`update contacts set hourly_rate_cents = ${rateCents} where id = ${id}`;
    return id;
  }

  /** Drei Kunden mit offenen Einträgen im März; Kunde C ohne Satz, wenn `ohneSatz` */
  async function dreiKunden(ohneSatz = false) {
    const a = await neuerKunde("Agentur Alster GmbH", 9500);
    const b = await neuerKunde("Bergmann Logistik KG", 8500);
    const c = await neuerKunde("Cityhof Hotel GmbH", ohneSatz ? null : 7000);
    const neu = (contactId: string, workedOn: string, minutes: number, extra: Record<string, unknown> = {}) =>
      entries.createServiceEntry(actor, { contactId, workedOn, minutes, description: "Betreuung", ...extra });
    await neu(a, "2026-03-03", 450, { project: "Wartung" });
    await neu(a, "2026-03-24", 300, { hourlyRateCents: 12_000 });
    await neu(a, "2026-03-25", 60, { nonBillable: true });
    await neu(b, "2026-03-10", 240);
    await neu(c, "2026-03-12", 100);
    return [a, b, c];
  }

  /** Was je Kunde zur Wahl steht: die offenen Einträge, wie die Liste beim Abrechnen sie zeigt */
  const auswahl = async (kunden: string[]) =>
    Promise.all(
      kunden.map(async (contactId) => ({ contactId, entryIds: (await entries.listServiceEntries({ contactId, status: "offen" })).map((e) => e.id) })),
    );

  /** Die Entwürfe ohne Kennungen und Zeitstempel, nach Kunde */
  const entwuerfe = async () =>
    Promise.all(
      (
        await sql`select i.id, c.name, i.status, i.issue_date::text, i.service_from::text, i.service_to::text, i.format, i.language, i.net, i.tax, i.gross,
                         i.contact_person_id
                    from invoices i join contacts c on c.id = i.contact_id order by c.name`
      ).map(async ({ id, ...rest }: Record<string, unknown>) => ({
        ...(rest as { name: string; net: number }),
        lines:
          await sql`select description, detail, quantity, unit, unit_price, tax_rate, net from invoice_lines where invoice_id = ${id as string} order by position`,
        entries: (await sql`select count(*)::int as n from service_entries where invoice_id = ${id as string}`)[0]!.n,
      })),
    );

  it("drei Kunden ergeben drei Entwürfe, jeder gleich dem, den Abrechnen je Kunde anlegt", async () => {
    const ergebnis = await abrechnen.billManyCustomers(actor, { kunden: await auswahl(await dreiKunden()) }, heute);
    expect(ergebnis).toHaveLength(3);
    expect(ergebnis.every((r) => "invoiceId" in r)).toBe(true);
    const sammel = await entwuerfe();

    await leer();
    for (const k of await auswahl(await dreiKunden())) await abrechnen.billServiceEntries(actor, k, heute);
    const einzeln = await entwuerfe();

    expect(sammel).toEqual(einzeln);
    expect(sammel.map((e) => [e.name, e.net, e.entries])).toEqual([
      ["Agentur Alster GmbH", 71_250 + 60_000, 2],
      ["Bergmann Logistik KG", 34_000, 1],
      ["Cityhof Hotel GmbH", 11_669, 1],
    ]);
  });

  it("fehlt bei einem Kunden der Stundensatz, entstehen die anderen Entwürfe, der Kunde steht mit Grund im Ergebnis", async () => {
    const [a, b, c] = await dreiKunden(true);
    const ergebnis = await abrechnen.billManyCustomers(actor, { kunden: await auswahl([a!, b!, c!]) }, heute);
    expect(ergebnis.map((r) => ("invoiceId" in r ? r.contactId : null))).toEqual([a, b, null]);
    expect(ergebnis[2]).toEqual({ contactId: c, error: expect.stringContaining("fehlt der Stundensatz") });
    expect((await entwuerfe()).map((e) => e.name)).toEqual(["Agentur Alster GmbH", "Bergmann Logistik KG"]);
    expect(await entries.listServiceEntries({ contactId: c, status: "offen" })).toHaveLength(1);
  });

  it("zwei gleichzeitige Läufe rechnen keinen Eintrag doppelt ab", async () => {
    const kunden = await auswahl(await dreiKunden());
    const [erster, zweiter] = await Promise.all([abrechnen.billManyCustomers(actor, { kunden }, heute), abrechnen.billManyCustomers(actor, { kunden }, heute)]);
    // Jeder Kunde ist in genau einem Lauf abgerechnet, im anderen steht der Grund
    for (const [i, k] of kunden.entries()) {
      expect(["invoiceId" in erster![i]!, "invoiceId" in zweiter![i]!].filter(Boolean)).toHaveLength(1);
      expect("error" in erster![i]! ? erster![i] : zweiter![i]).toMatchObject({ contactId: k.contactId, error: expect.stringContaining("nicht mehr offen") });
    }
    expect((await sql`select count(*)::int as n from invoices`)[0]!.n).toBe(3);
    expect(await entries.listServiceEntries({ status: "offen" })).toHaveLength(0);
  });

  it("ein Fehler, der kein Bedienfehler ist, bricht den Lauf ab, statt als Grund im Ergebnis zu stehen", async () => {
    const kunden = await auswahl(await dreiKunden());
    // Ein Tag, den es nicht gibt, lässt die Datenbank scheitern: kein UserError, sondern ein Fehler des Programms
    await expect(abrechnen.billManyCustomers(actor, { kunden }, "2026-02-30")).rejects.toThrow();
    expect((await sql`select count(*)::int as n from invoices`)[0]!.n).toBe(0);
  });
});
