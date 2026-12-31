import { startvorlage } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { userMessage } from "../../errors.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Steht in einem Text, den man selbst ändern kann, ein Zeichen, das keine Schrift setzt, nennt Haben Zeichen und Stelle statt
 * „Interner Fehler“ (#4573). U+50000 ist nicht vergeben und fehlt deshalb auch jeder Systemschrift.
 */
const ZEICHEN = "\u{50000}";

describe.skipIf(!testDatabaseUrl)("Nicht druckbares Zeichen im eigenen Text (Postgres)", () => {
  let rechnungen: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  let contactId: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb({ echtePdf: true });
    rechnungen = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate dunnings, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts,
      company, letterhead_profiles, beleg_layouts cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, bundesland, iban)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890', 'BE',
              'DE89370400440532013000')`;
    ({ id: contactId } = await contacts.createContact(actor, kunde("Beispiel GmbH")));
  });

  const kunde = (name: string) => ({
    kundennummer: "10001",
    name,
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
  const entwurf = (description: string) => ({
    contactId,
    issueDate: "2026-09-01",
    serviceFrom: null,
    serviceTo: null,
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    lines: [{ description, quantity: 1000, unit: "Std." as const, unitPrice: 10_000, taxRate: 1900 as const }],
  });
  const gespeichert = async () =>
    (
      await sql`select (select count(*)::int from invoices where number is not null) as rechnungen, (select count(*)::int from journal_entries) as buchungen,
      (select count(*)::int from invoice_number_counters where last > 0) as nummern, (select count(*)::int from dunnings) as mahnungen`
    )[0];
  const erwartet = "Haben kann das Zeichen U+50000 nicht drucken. Es steht in";
  const meldung = (vorgang: Promise<unknown>) =>
    vorgang.then(
      () => "gelungen",
      (error: unknown) => userMessage(error),
    );

  it("Festschreiben nennt Zeichen und Position und speichert nichts; mit geändertem Text gelingt es unter der ersten Nummer", async () => {
    const { id } = await rechnungen.createDraft(actor, entwurf(`Beratung ${ZEICHEN}`));
    const text = `${erwartet} „Beratung ${ZEICHEN}“ (Position 1). Bitte ändere es dort.`;
    expect(await meldung(rechnungen.finalizeInvoice(actor, id, kleinunternehmerStand))).toBe(text);
    expect(await meldung(rechnungen.invoiceDraftPdf(id))).toBe(text);
    expect(await gespeichert()).toEqual({ rechnungen: 0, buchungen: 0, nummern: 0, mahnungen: 0 });
    await rechnungen.updateDraft(actor, id, entwurf("Beratung"));
    expect((await rechnungen.finalizeInvoice(actor, id, kleinunternehmerStand)).number).toBe("2026-001");
  }, 60_000);

  it("mit eigenem Layout ebenso, statt ein anderes Layout zu empfehlen", async () => {
    const layouts = await import("../stammdaten/layouts.ts");
    const layout = await layouts.createLayout(actor, { name: "Eigene Rechnung", art: "beleg", source: startvorlage("beleg") });
    if (!("id" in layout)) throw new Error("Rückfrage statt Anlegen");
    await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id: layout.id });
    const { id } = await rechnungen.createDraft(actor, entwurf(`Beratung ${ZEICHEN}`));
    expect(await meldung(rechnungen.finalizeInvoice(actor, id, kleinunternehmerStand))).toBe(
      `${erwartet} „Beratung ${ZEICHEN}“ (Position 1). Bitte ändere es dort.`,
    );
  }, 60_000);

  it("Mahnung an einen Kontakt mit dem Zeichen im Namen nennt ihn, auch wenn die Rechnungsnummer selbst eines trägt", async () => {
    const dunning = await import("./dunning.ts");
    const { id: invoiceId } = await rechnungen.createDraft(actor, entwurf("Beratung"));
    await rechnungen.finalizeInvoice(actor, invoiceId, kleinunternehmerStand);
    // Eine Nummer wie aus einem Fremdsystem; auf der Mahnung steht dafür □ (#4572)
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update invoices set number = ${`2026-${ZEICHEN}`} where id = ${invoiceId}`;
    });
    await contacts.updateContact(actor, contactId, kunde(`Tokio ${ZEICHEN} GmbH`));
    const mahnung = { invoiceId, level: 1 as const, dueDate: "2026-10-25", fee: 0, flatFee: false, interest: null, intro: "Bitte zahlen.", closing: "" };
    const text = `${erwartet} „Tokio ${ZEICHEN} GmbH“ (Anschrift des Empfängers). Bitte ändere es dort.`;
    expect(await meldung(dunning.createDunning(actor, mahnung, "2026-10-15"))).toBe(text);
    expect(await gespeichert()).toMatchObject({ mahnungen: 0 });
  }, 60_000);
});
