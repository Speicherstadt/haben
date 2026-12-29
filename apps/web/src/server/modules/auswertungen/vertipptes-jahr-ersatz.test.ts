import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

const grenze = vi.hoisted(() => ({ aus: false }));
vi.mock("../../../lib/jahre.ts", async (original) => {
  const jahre = await original<typeof import("../../../lib/jahre.ts")>();
  return { ...jahre, jahrFehler: (tag: string) => (grenze.aus ? null : jahre.jahrFehler(tag)) };
});

/** Bucht wie eine frühere Version, die jedes Jahr annahm */
async function wieFrueher<T>(buchen: () => Promise<T>): Promise<T> {
  grenze.aus = true;
  try {
    return await buchen();
  } finally {
    grenze.aus = false;
  }
}

/*
 * Rechnungen mit vertipptem Leistungsjahr: Wann eine Ersatzrechnung geht, und ob sich der Ausfall einer Anzahlung aufheben
 * lässt, deren innergemeinschaftliche Lieferung laut Schlussrechnung erst 2206 kommt.
 */

const ACTOR = "test-user";
const HEUTE = "2026-12-05";
const FALSCH = "1026-11-12";
const ZUKUNFT = "2206-11-12";
const RICHTIG = "2026-11-12";

describe.skipIf(!testDatabaseUrl)("Ersatz und Ausfall bei vertipptem Jahr (Postgres)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("../bank/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");
  let opos: typeof import("./opos-abgleich.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("../bank/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    invoices = await import("../rechnungen/index.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
    opos = await import("./opos-abgleich.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(versteuerung: "ist" | "soll", rechtsform: "einzelunternehmen" | "gmbh" = "einzelunternehmen") {
    await leeren(
      sql,
    )`truncate document_cancellations, vat_returns, vat_frequencies, annual_submissions, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, cash_entries, journal_lines, journal_entries, document_amounts, documents, invoice_lines, invoices, invoice_number_counters,
      contact_versions, contacts, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010', 'DE136695976', 'BY',
              'DE89370400440532013000', ${versteuerung}, 'SKR03', ${rechtsform})`;
  }

  const kunde = async (eu: boolean) =>
    (
      await contacts.createContact(ACTOR, {
        kundennummer: "",
        name: "Nordwerk Software GmbH",
        strasse: "Hafenstraße 5",
        plz: eu ? "1010" : "20457",
        ort: eu ? "Wien" : "Hamburg",
        land: eu ? "AT" : "DE",
        email: "a@b.example",
        ustId: eu ? "ATU12345675" : "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;

  type Entwurf = Partial<Parameters<typeof import("../rechnungen/index.ts").createDraft>[1]>;
  const festschreiben = async (id: string) => (await invoices.finalizeInvoice(ACTOR, id, kleinunternehmerStand, { nullsatz: true })).id;
  async function rechnung(contactId: string, datum: string, leistung: string | null, netto: number, felder: Entwurf = {}) {
    const { id } = await invoices.createDraft(ACTOR, {
      contactId,
      issueDate: datum,
      serviceFrom: leistung,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: "regulaer",
      exemptionReason: "",
      lines: [{ description: "Ware", quantity: 1000, unit: "Psch." as const, unitPrice: netto, taxRate: felder.taxTreatment === "ig_lieferung" ? 0 : 1900 }],
      ...felder,
    });
    return festschreiben(id);
  }
  const monat = (month: number) => umsatzsteuer.computeVatFigures({ year: 2026, month });
  async function postenStimmen() {
    for (const stichtag of ["1026-11-30", "2026-11-30", "2026-12-31"]) {
      expect((await opos.oposAbgleich(stichtag)).zeilen.filter((z) => z.journal !== z.quelle)).toEqual([]);
    }
  }

  it.each([
    [FALSCH, null],
    [FALSCH, FALSCH],
    [FALSCH, RICHTIG],
    [RICHTIG, FALSCH],
    [RICHTIG, ZUKUNFT],
  ])("keine Ersatzrechnung für eine Rechnung vom %s mit Leistung %s", async (datum, leistung) => {
    await firma("soll");
    const contactId = await kunde(false);
    const alt = await wieFrueher(() => rechnung(contactId, datum, leistung, 100_000));
    await invoices.cancelInvoice(ACTOR, alt, HEUTE);
    await expect(invoices.copyInvoice(ACTOR, alt, HEUTE, { replacement: true })).rejects.toThrow("Kopiere die Rechnung, statt sie zu ersetzen");
    expect((await invoices.copyInvoice(ACTOR, alt, HEUTE)).replacesInvoiceId).toBeNull();
  });

  it.each(
    (["ist", "soll"] as const).flatMap((versteuerung) =>
      (["einzelunternehmen", "gmbh"] as const).flatMap((rechtsform) =>
        (["regulaer", "steuerfrei"] as const).map((behandlung) => [versteuerung, rechtsform, behandlung] as const),
      ),
    ),
  )("nur das Rechnungsdatum vertippt: kein Ersatz, sein Erlös stünde bei Ist in 1026 (%s, %s, %s)", async (versteuerung, rechtsform, behandlung) => {
    await firma(versteuerung, rechtsform);
    const contactId = await kunde(false);
    const steuerfrei: Entwurf = {
      taxTreatment: "steuerfrei",
      exemptionReason: "§ 4 Nr. 21 UStG",
      lines: [{ description: "Kurs", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 0 }],
    };
    const felder = behandlung === "steuerfrei" ? steuerfrei : {};
    const alt = await wieFrueher(() => rechnung(contactId, FALSCH, RICHTIG, 100_000, felder));
    await invoices.cancelInvoice(ACTOR, alt, HEUTE);
    const altbuchungen = () => sql`select id from journal_entries where date < '2000-01-01' order by id`;
    const vorher = await altbuchungen();
    await expect(invoices.copyInvoice(ACTOR, alt, HEUTE, { replacement: true }).then(({ id }) => festschreiben(id))).rejects.toThrow(
      "Kopiere die Rechnung, statt sie zu ersetzen",
    );
    await rechnung(contactId, RICHTIG, RICHTIG, 100_000, felder);
    expect(await altbuchungen()).toEqual(vorher);
    await postenStimmen();
  });

  it.each([
    ["ist", false],
    ["ist", true],
    ["soll", false],
    ["soll", true],
  ] as const)(
    "Anzahlung auf eine Lieferung von 2206 ausgebucht: Der Ausfall lässt sich aufheben, danach das Storno (%s, neue Schlussrechnung: %s)",
    async (versteuerung, neu) => {
      await firma(versteuerung);
      const contactId = await kunde(true);
      const ig = { taxTreatment: "ig_lieferung" } as const;
      const anzahlung = await rechnung(contactId, "2026-10-05", null, 100_000, { ...ig, variant: "abschlag", advanceType: "anzahlung" });
      const schlussrechnung = (datum: string) =>
        wieFrueher(() => rechnung(contactId, datum, ZUKUNFT, 300_000, { ...ig, variant: "schluss", deducts: [anzahlung] }));
      const erste = await schlussrechnung(RICHTIG);
      if (neu) await wieFrueher(() => invoices.cancelInvoice(ACTOR, erste, "2026-11-13"));
      const schluss = neu ? await schlussrechnung("2026-11-14") : erste;
      await bank.writeOff(ACTOR, { kind: "forderungsausfall", invoiceId: anzahlung, date: "2026-11-20" });
      const [ausfall] = await sql`select id from write_offs`;
      await bank.reverseWriteOff(ACTOR, ausfall!.id as string, "2026-11-21");
      await invoices.cancelInvoice(ACTOR, schluss, HEUTE);
      await invoices.cancelInvoice(ACTOR, anzahlung, HEUTE);
      expect((await monat(10)).kz41 + (await monat(11)).kz41 + (await monat(12)).kz41).toBe(0);
      await postenStimmen();
    },
  );
});
