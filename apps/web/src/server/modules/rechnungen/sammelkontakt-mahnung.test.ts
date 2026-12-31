import { buildEInvoice, type DunningDocument, type RatenzahlungDocument } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { sammelkontaktStand } from "./test-sammelkontakt-stand.ts";

const briefe = vi.hoisted(() => [] as (DunningDocument | RatenzahlungDocument)[]);
vi.mock("@haben/dokumente", async (original) => {
  const echt = await original<typeof import("@haben/dokumente")>();
  return {
    ...echt,
    buildDunningPdf: (doc: DunningDocument) => {
      briefe.push(doc);
      return echt.buildDunningPdf(doc);
    },
    buildRatenzahlungPdf: (doc: RatenzahlungDocument) => {
      briefe.push(doc);
      return echt.buildRatenzahlungPdf(doc);
    },
  };
});

describe.skipIf(!testDatabaseUrl)("Schreiben zu Rechnungen am Sammelkontakt (#4485)", () => {
  let sql: postgres.Sql;
  let rechnungen: typeof import("./index.ts");
  let fremd: typeof import("./fremdrechnung.ts");
  const actor = "test-user";
  const heute = "2026-10-28";
  const erika = { name: "Erika Muster", strasse: "Gartenweg 5", plz: "80331", ort: "München", land: "DE", email: "erika@example.com" };
  const shop = "shop@example.com";
  const kontakt = (isSammelkontakt = true) => sammelkontaktStand(sql, actor, { kontenrahmen: "SKR03", versteuerung: "ist", isSammelkontakt, email: shop });

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    fremd = await import("./fremdrechnung.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function rechnung(empfaenger?: Partial<typeof erika> & { name: string }) {
    const contactId = await kontakt();
    const eingabe = {
      number: "WS-2001",
      issueDate: "2026-10-02",
      dueDate: "2026-10-16",
      contactId,
      taxes: [{ rate: 1900, net: 4193, tax: 797 }],
      empfaenger,
    };
    const { id } = await fremd.adoptForeignInvoice(actor, eingabe, new TextEncoder().encode("%PDF-1.7\n% Original\n"), kleinunternehmerStand);
    return { id, contactId };
  }
  const mahnen = (invoiceId: string, level: 1 | 2 = 1) =>
    rechnungen.createDunning(
      actor,
      {
        invoiceId,
        level,
        dueDate: "2026-11-11",
        fee: 0,
        flatFee: false,
        interest: null,
        intro: "Bitte zahlen.",
        closing: "",
      },
      heute,
    );
  const raten = (invoiceId: string) =>
    rechnungen.ratenzahlungVereinbaren(
      actor,
      {
        invoiceId,
        installments: ["2026-11-03", "2026-12-03"].map((dueDate) => ({ dueDate, amount: 2495 })),
      },
      heute,
    );

  it("bestätigt, druckt und adressiert beide Stufen mit dem versiegelten Empfänger, auch nach Änderung des Kontakts", async () => {
    const { id, contactId } = await rechnung(erika);
    await sql`update contacts set is_sammelkontakt = false where id = ${contactId}`;
    expect((await rechnungen.dunningDraft(id, heute))?.invoice.customer).toBe(erika.name);
    for (const level of [1, 2] as const) {
      const mahnung = await mahnen(id, level);
      expect(briefe.at(-1)?.buyer).toMatchObject(erika);
      expect(await rechnungen.dunningMailDraft(mahnung.id)).toMatchObject({ to: erika.email, empfaengerQuelle: "vom Beleg", ansprechpartnerEmail: "" });
    }
  });

  it("nimmt im Ratenbrief die Anschrift vom Beleg und lässt die Mail ohne eigene Adresse leer", async () => {
    const { id } = await rechnung({ ...erika, email: "" });
    const plan = await raten(id);
    expect(briefe.at(-1)?.buyer).toMatchObject({ name: erika.name, strasse: erika.strasse });
    expect(await rechnungen.ratenzahlungMailDraft(plan.id)).toMatchObject({ to: "", empfaengerQuelle: "" });
    expect(briefe.at(-1)?.buyer.email).toBeUndefined();
  });

  it("übernimmt keine Adressliste aus dem Shop und keine Adresse des Sammelkontakts", async () => {
    const { id } = await rechnung({ ...erika, email: "erika@example.com, jemand@example.com" });
    expect((await rechnungen.dunningMailDraft((await mahnen(id)).id)).to).toBe("");
  });

  it("verwirft das Postfach des Sammelkontakts auch als vermeintliche Empfängeradresse", async () => {
    const { id } = await rechnung({ ...erika, email: shop.toUpperCase() });
    expect((await rechnungen.dunningMailDraft((await mahnen(id)).id)).to).toBe("");
  });

  it.each(["Mahnung", "Ratenbrief"])("%s geht auch von Hand nicht an den Sammelkontakt", async (art) => {
    const { id } = await rechnung(erika);
    const mail = { to: `${erika.email}, ${shop.toUpperCase()}`, subject: art, body: "Bitte zahlen." };
    const versand =
      art === "Mahnung"
        ? rechnungen.sendDunningMail(actor, (await mahnen(id)).id, mail, heute)
        : rechnungen.sendRatenzahlungMail(actor, (await raten(id)).id, mail);
    await expect(versand).rejects.toThrow(/Sammelkontakt/);
  });

  it("mischt auch nach Umstellung des Kontakts keine offenen Posten mit versiegeltem Empfänger", async () => {
    const { contactId } = await rechnung(erika);
    await sql`update contacts set is_sammelkontakt = false where id = ${contactId}`;
    expect(await rechnungen.uebersichtAmKontakt(contactId, heute)).toBeNull();
    expect(await rechnungen.offeneRechnungen(contactId, heute)).toBeNull();
  });

  it.each([undefined, { name: erika.name }, { ...erika, plz: "" }])(
    "stoppt ohne Name oder vollständige Anschrift auch bei 49,90 Euro (%o)",
    async (empfaenger) => {
      const { id } = await rechnung(empfaenger);
      const grund = empfaenger ? /Anschrift/ : /Name/;
      expect((await rechnungen.dunningDraft(id, heute))?.problem).toMatch(grund);
      expect((await rechnungen.ratenzahlungVorschlag(id, heute))?.problem).toMatch(grund);
      await expect(mahnen(id)).rejects.toThrow(grund);
      await expect(raten(id)).rejects.toThrow(grund);
      expect(await rechnungen.dunningsFor([id])).toEqual([]);
    },
  );

  it.each([
    [{ ...erika, land: "Deutschland" }, /Ländercode/],
    [{ ...erika, name: "Erika \uFFFF" }, /drucken/],
  ] as const)("erklärt vor dem Erstellen, warum die Anschrift nicht druckbar ist (%o)", async (empfaenger, grund) => {
    const { id } = await rechnung(empfaenger);
    expect((await rechnungen.dunningDraft(id, heute))?.problem).toMatch(grund);
    expect((await rechnungen.ratenzahlungVorschlag(id, heute))?.problem).toMatch(grund);
    await expect(mahnen(id)).rejects.toThrow(grund);
    await expect(raten(id)).rejects.toThrow(grund);
    expect(await rechnungen.dunningsFor([id])).toEqual([]);
  });

  it("bietet für Sammelkontakte auch über direkte Aufrufe keine gemeinsame Übersicht an", async () => {
    const { contactId } = await rechnung(erika);
    expect(await rechnungen.uebersichtAmKontakt(contactId, heute)).toBeNull();
    expect(await rechnungen.offeneRechnungen(contactId, heute)).toBeNull();
    expect(await rechnungen.offeneRechnungenPdf(contactId, heute)).toBeNull();
    await expect(rechnungen.offeneRechnungenMailDraft(contactId, "", heute)).rejects.toThrow();
  });

  async function ausXml(contactId: string) {
    const doc = { ...sampleDocument({ number: "WS-2001", buyer: erika }), issueDate: "2026-10-02", dueDate: "2026-10-16" };
    const { xml } = await buildEInvoice({ ...doc, format: "xrechnung-cii", buyer: { ...erika, leitwegId: "991-12345-67" } });
    const datei = { bytes: new TextEncoder().encode(xml), filename: "WS-2001.xml", mimeType: "application/xml" };
    return fremd.adoptForeignInvoiceFile(actor, { ...(await fremd.foreignInvoiceProposal(datei)), contactId }, datei, kleinunternehmerStand);
  }
  it.each([false, true])("hält die Erinnerung bei Zahlung vom Empfänger an, frühere Übernahme %s", async (alt) => {
    const contactId = await kontakt(!alt);
    const { id } = await ausXml(contactId);
    await sql`update contacts set is_sammelkontakt = true, payment_reminders = true where id=${contactId}`;
    await sql`insert into mail_log (invoice_id, kind, recipient, subject, ok) values (${id}, 'rechnung', ${erika.email}, 'Rechnung', true)`;
    const { zahlungserinnerungen } = await import("./zahlungserinnerung.ts");
    const { mahnBankstand, createAccount } = await import("../bank/index.ts");
    const konto = (await createAccount(actor, { name: "Geschäftskonto", iban: "DE89370400440532013000" })).id;
    const [batch] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, added, skipped, warnings)
      values (${konto}, 'Abruf', ${crypto.randomUUID()}, 'camt053', '2026-10-01', '2026-10-28', 1, 0, '[]'::jsonb) returning id`;
    const abfragen = () => zahlungserinnerungen(heute, mahnBankstand);
    expect((await abfragen()).bereit).toMatchObject([{ id, customer: "Webshop-Kunden (Erika Muster)", empfaenger: erika.email }]);
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
      values (${konto}, ${batch!.id}, '2026-10-28', 1109, 'EUR', ${erika.name}, 'Teilzahlung', ${crypto.randomUUID()})`;
    const ergebnis = await abfragen();
    expect(ergebnis.bereit).toEqual([]);
    expect(ergebnis.angehalten).toMatchObject([{ id, empfaenger: erika.email }]);
  });

  it("liest frühere Übernahmen nur am Sammelkontakt aus dem XML und ändert die Rechnung nicht", async () => {
    const contactId = await kontakt(false);
    const { id } = await ausXml(contactId);
    const stand = () => sql`select buyer,xml from invoices where id = ${id}`;
    const vorher = await stand();
    expect(vorher[0]!.buyer).not.toHaveProperty("empfaenger");
    expect((await rechnungen.dunningDraft(id, heute))?.invoice.customer).toBe("Webshop-Kunden");
    await sql`update contacts set is_sammelkontakt = true where id = ${contactId}`;
    const mahnung = await mahnen(id);
    expect(briefe.at(-1)?.buyer).toMatchObject(erika);
    expect((await rechnungen.dunningMailDraft(mahnung.id)).to).toBe(erika.email);
    expect(await stand()).toEqual(vorher);
  });

  it("die Freigabe bietet nie das frühere Postfach des Sammelkontakts an", async () => {
    const { id, contactId } = await rechnung(erika);
    await sql`update contacts set payment_reminders = true where id = ${contactId}`;
    await sql`insert into mail_log (invoice_id, kind, recipient, subject, ok) values (${id}, 'rechnung', ${shop}, 'Rechnung', true)`;
    const { zahlungserinnerungen } = await import("./zahlungserinnerung.ts");
    const { bereit } = await zahlungserinnerungen(heute, { umsaetzeBis: async () => () => heute, wartendeEingaenge: async () => new Set() });
    expect(bereit).toMatchObject([{ id, empfaenger: erika.email }]);
  });
});
