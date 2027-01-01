import { buildEInvoice } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, expect, it, describe, vi } from "vitest";
import { sampleDocument } from "../../../../../../packages/dokumente/src/samples.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

const grenze = vi.hoisted(() => ({ aus: false }));
vi.mock("../../../lib/jahre.ts", async (original) => {
  const jahre = await original<typeof import("../../../lib/jahre.ts")>();
  return { ...jahre, jahrFehler: (tag: string) => (grenze.aus ? null : jahre.jahrFehler(tag)) };
});

/*
 * „So wird gebucht“ (#3743) beim Übernehmen eines Stornos zu einer Rechnung mit vertipptem Jahr: Rechnung SHOP-1042 über
 * 119,00 € vom 12.11.1026, gebucht von einer früheren Version, die jedes Jahr annahm.
 */
const ACTOR = "test-user";
const FALSCH = "1026-11-12";
const FAELLE = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) =>
  (["ist", "soll"] as const).flatMap((versteuerung) =>
    (["einzelunternehmen", "gmbh"] as const).flatMap((rechtsform) =>
      [undefined, FALSCH].map((leistung) => [kontenrahmen, versteuerung, rechtsform, leistung] as const),
    ),
  ),
);

describe.skipIf(!testDatabaseUrl)("Buchungsvorschau zum Storno einer Rechnung mit vertipptem Jahr (Postgres)", () => {
  let sql: postgres.Sql;
  let foreign: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    foreign = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const datei = (bytes: Uint8Array) => ({ bytes, filename: "original.pdf", mimeType: "application/pdf" });
  const buchungen = async () =>
    (
      await sql`select e.id, e.date::text as datum, e.description as titel,
          (select json_agg(l.account || ' ' || l.debit || ' ' || l.credit order by l.account, l.debit, l.credit) from journal_lines l where l.entry_id = e.id) as zeilen
        from journal_entries e order by e.date, e.description`
    ).map(({ id, datum, titel, zeilen }) => ({
      id: id as string,
      buchung: { datum: datum as string, titel: titel as string, zeilen: (zeilen as string[]).toSorted() },
    }));

  it.each(FAELLE)(
    "nennt die Buchungen am vertippten Tag wie das Übernehmen (%s, %s, %s, Leistung %s)",
    async (kontenrahmen, versteuerung, rechtsform, leistung) => {
      await leeren(sql)`truncate seals, audit_log, company, year_closings, invoice_settlements, invoices, invoice_number_counters, contacts, journal_entries,
        write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, cost_centers, betriebe cascade`;
      await sql`insert into company (id, name, rechtsform, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, kontenrahmen, versteuerung)
        values (1, 'Erika Mustermann', ${rechtsform}, 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
                'DE123456789', 'BE', 'DE89370400440532013000', ${kontenrahmen}, ${versteuerung})`;
      const kunde = { kundennummer: "", name: "Musterkunde GmbH", strasse: "Marktplatz 3", plz: "93047", ort: "Regensburg", land: "DE", email: "" };
      const { id: contactId } = await contacts.createContact(ACTOR, { ...kunde, ustId: "", iban: "", leitwegId: "", defaultFormat: null });
      const lines = [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: 10_000, taxRate: 1900 as const }];
      const zeitraum = { serviceFrom: leistung, serviceTo: leistung };
      const rechnung = await buildEInvoice({ ...sampleDocument({ number: "SHOP-1042", lines }), issueDate: FALSCH, dueDate: FALSCH, ...zeitraum });
      const storno = await buildEInvoice({
        ...sampleDocument({ kind: "storno", number: "SHOP-S-1", lines }),
        issueDate: "2026-12-05",
        dueDate: "2026-12-05",
        ...zeitraum,
        corrects: { number: "SHOP-1042", issueDate: FALSCH },
      });
      grenze.aus = true;
      const { id: invoiceId } = await (async () => {
        const vorschlag = await foreign.foreignInvoiceProposal(datei(rechnung.pdf));
        return foreign.adoptForeignInvoiceFile(ACTOR, { ...vorschlag, contactId }, datei(rechnung.pdf), kleinunternehmerStand);
      })().finally(() => {
        grenze.aus = false;
      });
      const bekannt = new Set((await buchungen()).map(({ id }) => id));
      const angaben = { invoiceId, number: "SHOP-S-1", issueDate: "2026-12-05" };
      const vorschau = await foreign.uebernahmeVorschau("storno", angaben, datei(storno.pdf), {
        umsatzStand: kleinunternehmerStand,
        startInHaben: async () => "2026-01-01",
      });
      if ("problem" in vorschau) throw new Error(vorschau.problem);
      await foreign.adoptForeignCancellationFile(ACTOR, angaben, datei(storno.pdf));
      const neu = (await buchungen()).filter(({ id }) => !bekannt.has(id)).map(({ buchung }) => buchung);
      const angezeigt = vorschau.buchungen.map(({ datum, titel, zeilen }) => ({
        datum,
        titel,
        zeilen: zeilen.map((z) => `${z.account} ${z.debit} ${z.credit}`).sort(),
      }));
      expect(angezeigt.sort((a, b) => a.titel.localeCompare(b.titel))).toEqual(neu.toSorted((a, b) => a.titel.localeCompare(b.titel)));
      expect([...new Set(neu.map(({ datum }) => datum))]).toEqual([FALSCH]);
    },
    60_000,
  );
});
