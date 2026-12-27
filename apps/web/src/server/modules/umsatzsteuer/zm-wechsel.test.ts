import type { ElsterClient } from "@haben/elster";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { EricGeprueftClient } from "../../test-eric.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { beimSendenBeendet } from "../elster/test-abbruch.ts";

/** Dieselben Umsätze dürfen nicht für ein Quartal und das Kalenderjahr gemeldet werden (§ 18a Abs. 9 UStG, #2717) */
describe.skipIf(!testDatabaseUrl)("Wechsel des Meldezeitraums, während eine ZM unterwegs ist (Postgres)", () => {
  let zm: typeof import("./zm.ts");
  let zeitraum: typeof import("./zeitraum.ts");
  let gemeldet: typeof import("./zm-gemeldet.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let elster: typeof import("../elster/index.ts");
  let dbm: typeof import("../../db/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const jahr = { year: 2025, month: 45 };
  const q1 = { year: 2025, month: 41 };

  beforeAll(async () => {
    process.env.HABEN_EVATR = "off";
    sql = await setupTestDb();
    zm = await import("./zm.ts");
    zeitraum = await import("./zeitraum.ts");
    gemeldet = await import("./zm-gemeldet.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    elster = await import("../elster/index.ts");
    dbm = await import("../../db/index.ts");
  }, 30_000);

  afterAll(async () => {
    delete process.env.HABEN_EVATR;
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate elster_jobs, vat_frequencies, zm_filings, zm_submissions, vat_return_submissions, vat_returns, elster_certificates,
      journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE136695976', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    const { encrypt } = await import("../../crypto.ts");
    await sql`insert into elster_certificates (filename, ciphertext) values ('test.pfx', ${encrypt(Buffer.from("pfx"))})`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Kunde",
      strasse: "Ring 1",
      plz: "1010",
      ort: "Wien",
      land: "AT",
      email: "a@b.example",
      ustId: "ATU12345678",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const draft = await invoices.createDraft(actor, {
      contactId: contact.id,
      issueDate: "2025-02-10",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: "reverse_charge",
      exemptionReason: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: 0 }],
    });
    await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  });

  const stelle = (zmJaehrlich: boolean) => zeitraum.saveFrequency(actor, { year: 2025, fromMonth: 1, frequency: "keine", zmJaehrlich });
  const senden = (period: typeof jahr, client: ElsterClient) => zm.submitZm(actor, client, { kind: "send", period, pin: "1", herstellerId: "12345" });
  /** Wie ERiC, nicht als simuliert erkennbar; `unterwegs` läuft, während die Meldung beim BZSt ankommt */
  function eric(unterwegs: () => Promise<unknown> = async () => {}): ElsterClient {
    const fake = new EricGeprueftClient();
    return {
      validate: (...args) => fake.validate(...args),
      fetchPostfach: (...args) => fake.fetchPostfach(...args),
      send: async (...args) => {
        await unterwegs();
        return fake.send(...args);
      },
    };
  }
  const beimBzst = () => gemeldet.gemeldeteZmZeitraeume(dbm.db);

  it.each([
    ["Quartal", false, q1, jahr],
    ["Kalenderjahr", true, jahr, q1],
  ] as const)(
    "meldet nicht doppelt, wenn der Meldezeitraum wechselt, während das %s gesendet wird",
    async (_name, vorher, erst, dann) => {
      await stelle(vorher);
      let wechsel: Promise<unknown> | undefined;
      await senden(
        erst,
        eric(async () => {
          wechsel = stelle(!vorher).catch((error: unknown) => error);
          // Ein Schutz darf ablehnen oder auf das Ende der Übermittlung warten
          await Promise.race([wechsel, new Promise((resolve) => setTimeout(resolve, 1000))]);
        }),
      );
      await wechsel;
      await senden(dann, eric()).catch(() => {});
      expect(await beimBzst()).toEqual([erst]);
    },
    30_000,
  );

  it("meldet nicht doppelt, wenn der Meldezeitraum wechselt, solange die Übermittlung des Quartals unklar ist", async () => {
    await stelle(false);
    const { id } = await beimSendenBeendet(sql, (client) => senden(q1, client));
    expect(await elster.auftragStand(id)).toMatchObject({ status: "unklar" });
    // Dasselbe Quartal sperrt Haben, bis der Nutzer es klärt
    await expect(senden(q1, eric())).rejects.toThrow(/unklar/);

    await stelle(true).catch(() => {});
    await senden(jahr, eric()).catch(() => {});
    const { klaeren } = await import("../finanzamt/test-klaeren.ts");
    await klaeren(id, "angekommen");
    expect(await beimBzst()).toEqual([q1]);
  }, 30_000);

  // Kontrollen: widerlegte Verdachte
  it("lehnt die jährliche Meldung aus einer Einstellungsdatei ohne Befreiung ab", async () => {
    const { withActor } = await import("../../db/actor.ts");
    await expect(
      withActor(actor, (tx) => zeitraum.saveFrequencyIn(tx, { year: 2025, fromMonth: 1, frequency: "monatlich", zmJaehrlich: true })),
    ).rejects.toThrow(/befreit/);
    await expect(sql`insert into vat_frequencies (year, from_month, frequency, zm_jaehrlich) values (2025, 1, 'monatlich', true)`).rejects.toThrow(
      /zm_jaehrlich/,
    );
  });

  it("die Meldung für das Jahr bleibt unveränderlich und auf gültige Zeiträume begrenzt", async () => {
    await stelle(true);
    await senden(jahr, eric());
    await expect(sql`update zm_submissions set zeilen = '[]'::jsonb`).rejects.toThrow();
    await expect(sql`delete from zm_submissions`).rejects.toThrow();
    await expect(
      sql`insert into zm_submissions (year, month, kind, ok, code, message, zeilen, request_xml, response_xml, server_response_xml) values (2025, 46, 'send', true, 0, '', '[]'::jsonb, '', '', '')`,
    ).rejects.toThrow(/zm_submissions_month/);
  });

  it("sendet die Meldung für das Jahr bei gleichzeitigen Aufrufen nur einmal", async () => {
    await stelle(true);
    const ergebnisse = await Promise.allSettled([1, 2, 3].map(() => senden(jahr, eric())));
    expect(ergebnisse.filter((e) => e.status === "fulfilled")).toHaveLength(1);
  }, 30_000);
});
