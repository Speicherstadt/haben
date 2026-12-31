import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { kleinunternehmerStand } from "../modules/auswertungen/test-umsatz-stand.ts";

// Führt den Handler selbst aus, ohne HTTP-Laufzeit und Middleware; der Kontext ist die Sitzung von „vertrieb“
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

// biome-ignore lint/suspicious/noExplicitAny: die Antworten der Handler werden hier nur stichprobenartig gelesen
type Fn = (a: { data: unknown; context: unknown }) => Promise<any>;
const context = { user: { id: "vertrieb-user", role: "vertrieb", name: "V" } };

describe.skipIf(!testDatabaseUrl)("Was „vertrieb“ nicht erfährt (Postgres, #607)", () => {
  let bank: typeof import("../modules/bank/index.ts");
  let invoices: typeof import("../modules/rechnungen/index.ts");
  let contacts: typeof import("../modules/stammdaten/contacts.ts");
  let persons: typeof import("../modules/stammdaten/contact-persons.ts");
  let fns: typeof import("./invoices.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;
  const basisKontakt = {
    strasse: "Hafenstraße 5",
    plz: "20457",
    ort: "Hamburg",
    land: "DE",
    email: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("../modules/bank/index.ts");
    invoices = await import("../modules/rechnungen/index.ts");
    contacts = await import("../modules/stammdaten/contacts.ts");
    persons = await import("../modules/stammdaten/contact-persons.ts");
    fns = await import("./invoices.ts");
  }, 120_000);
  afterAll(async () => void (await sql?.end()));

  beforeEach(async () => {
    await leeren(sql)`truncate invoice_settlements, dunnings, journal_lines, journal_entries, allocations, write_offs,
      cash_entries, invoice_taxes, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'r@example.com', '+49 941 1', '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'soll', 'SKR03', 14)`;
    contactId = (await contacts.createContact(actor, { ...basisKontakt, kundennummer: "10001", name: "Nordwerk GmbH", email: "a@nordwerk.example" })).id;
  }, 60_000);

  const entwurf = (netto: number, correctsId?: string) =>
    invoices.createDraft(
      actor,
      {
        contactId,
        issueDate: "2026-09-01",
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        skonto: [],
        lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900 }],
      },
      correctsId ? { kind: "korrektur", correctsId } : {},
    );
  const fest = async () => (await invoices.finalizeInvoice(actor, (await entwurf(13_361)).id, kleinunternehmerStand)).id;
  const hole = (id: string) => (fns.getInvoiceDetail as unknown as Fn)({ data: id, context });

  it("bekommt bei neuen und gespeicherten Entwürfen keinen Buchbeginn aus dem Journal (#4416)", async () => {
    const neu = await (fns.getNewInvoice as unknown as Fn)({ data: undefined, context });
    const gespeichert = await hole((await entwurf(10_000)).id);
    expect(neu.kontext.datumsstand).toBeNull();
    expect(gespeichert.kontext.datumsstand).toBeNull();
  });

  it("bekommt im Rechnungseditor die eigenen Erlöskonten, aber keine Aufwandskonten der Buchhaltung (#1281)", async () => {
    await sql`delete from own_accounts`;
    await sql`insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
      values ('SKR03', '8410', 'Erlöse Workshops', 'erloese19', 'test-user'), ('SKR03', '4999', 'Abfindung Beispielperson', 'software', 'test-user')`;
    const neu = await (fns.getNewInvoice as unknown as Fn)({ data: undefined, context });
    const gespeichert = await hole((await entwurf(10_000)).id);
    expect(neu.kontext.erloeskonten.map((k: { account: string }) => k.account)).toEqual(["8410"]);
    for (const antwort of [neu, gespeichert]) expect(JSON.stringify(antwort)).not.toContain("Abfindung Beispielperson");
    expect(JSON.stringify(gespeichert)).toContain("Erlöse Workshops");
    await sql`delete from own_accounts`;
  }, 60_000);

  it("verrät über den Korrekturentwurf nicht den ausgebuchten Betrag der festgeschriebenen Rechnung", async () => {
    const rechnung = await fest();
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: rechnung, date: "2026-11-10", amount: 5_000 });
    const korrektur = await entwurf(-13_361, rechnung);
    const detail = await hole(korrektur.id);
    expect(detail.issues.join(" | ")).not.toMatch(/ausgebucht/);
  }, 60_000);

  it("verrät über den Korrekturentwurf nicht, ob die festgeschriebene Rechnung unbezahlt ist", async () => {
    const rechnung = await fest();
    const korrektur = await entwurf(-13_361, rechnung);
    const detail = await hole(korrektur.id);
    expect(detail.issues.join(" | ")).not.toMatch(/ist ein Storno/);
  }, 60_000);

  it("verrät über die Ersatzrechnung nichts zur ersetzten Rechnung", async () => {
    const rechnung = await fest();
    const ersatz = await entwurf(13_361);
    await sql`update invoices set replaces_invoice_id = ${rechnung} where id = ${ersatz.id}`;
    expect((await hole(ersatz.id)).issues).toEqual([]);
  }, 60_000);

  it("liefert keine Ansprechpartner von Lieferanten und darüber nicht deren Anschrift", async () => {
    const lieferant = await contacts.createContact(actor, {
      ...basisKontakt,
      kundennummer: "",
      name: "Geheimlieferant AG",
      strasse: "Lieferweg 9",
      isCustomer: false,
      isSupplier: true,
    });
    await persons.createContactPerson(actor, lieferant.id, { name: "Lisa Liefer", anrede: "" } as never);
    const neu = await (fns.getNewInvoice as unknown as Fn)({ data: undefined, context });
    expect(neu.kontext.contacts.map((c: { id: string }) => c.id)).not.toContain(lieferant.id);
    expect(JSON.stringify(neu.kontext.contactPersons)).not.toContain("Lisa Liefer");
  }, 60_000);

  const lieferantAnlegen = () =>
    contacts.createContact(actor, {
      ...basisKontakt,
      kundennummer: "",
      name: "Geheimlieferant AG",
      strasse: "Lieferweg 9",
      isCustomer: false,
      isSupplier: true,
    });
  /** Text der Blattvorschau, wie „vertrieb“ sie im Editor abruft */
  const vorschau = async (eingabe: {
    contactId: string;
    draftId?: string;
    corrects?: { number: string; issueDate: string };
    variant?: "schluss";
    lines?: object[];
  }) => {
    const { documentPreviewSchema } = await import("../modules/rechnungen/document-preview.ts");
    const data = documentPreviewSchema.parse({
      kind: "rechnung",
      number: "",
      issueDate: "2026-09-01",
      dueDate: "2026-09-15",
      validUntil: null,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      buyerOrderReference: "",
      sellerOrderReference: "",
      despatchAdviceReference: "",
      lines: [],
      plan: [],
      intro: "",
      note: "",
      taxTreatment: "regulaer",
      exemptionReason: "",
      taxDetails: null,
      priceMode: "netto",
      language: "de",
      variant: null,
      corrects: null,
      currency: "EUR",
      skonto: [],
      sepaMandateId: null,
      design: {},
      ...eingabe,
    });
    const blatt: { text: { lines: string[] }[] } = await (fns.renderDocumentPreview as unknown as Fn)({ data, context });
    return blatt.text.flatMap((teil) => teil.lines).join("\n");
  };
  /** Entwurf einer Teilkorrektur zu einer Rechnung, deren Kunde danach umgezogen ist */
  const korrekturNachUmzug = async () => {
    const rechnung = await fest();
    await contacts.updateContact(actor, contactId, { ...basisKontakt, kundennummer: "10001", name: "Nordwerk GmbH", strasse: "Neue Straße 9" });
    return entwurf(-5_000, rechnung);
  };

  it("zeigt in der Vorschau nicht die Anschrift eines Lieferanten", async () => {
    const lieferant = await lieferantAnlegen();
    const text = await vorschau({ contactId: lieferant.id });
    expect(text).toContain("[Kunde wählen]");
    expect(text).not.toContain("Lieferweg 9");
  }, 60_000);

  it("zeigt in der Vorschau einer Korrektur die Anschrift der ursprünglichen Rechnung, die auch der Entwurf nennt (#4048)", async () => {
    const korrektur = await korrekturNachUmzug();
    expect((await hole(korrektur.id)).corrects.buyer.strasse).toBe("Hafenstraße 5");
    const text = await vorschau({ contactId, draftId: korrektur.id });
    expect(text).toContain("Hafenstraße 5");
    expect(text).not.toContain("Neue Straße 9");
  }, 60_000);

  it("liefert über die Vorschau keinen Käufer einer festgeschriebenen Korrektur und keinen zu einem Lieferanten (#4048)", async () => {
    const korrektur = await korrekturNachUmzug();
    expect(await vorschau({ contactId: (await lieferantAnlegen()).id, draftId: korrektur.id })).toContain("[Kunde wählen]");
    await invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand);
    const text = await vorschau({ contactId, draftId: korrektur.id });
    expect(text).toContain("Neue Straße 9");
    expect(text).not.toContain("Hafenstraße 5");
  }, 60_000);

  const position = { description: "Verlegen", quantity: 1000, unit: "Psch." as const, taxRate: 1900 as const, arbeitskosten: true };
  const eingabe = (kunde: string, unitPrice: number, mehr: object = {}) => ({
    contactId: kunde,
    issueDate: "2026-09-01",
    serviceFrom: null,
    serviceTo: null,
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    lines: [{ ...position, unitPrice }],
    ...mehr,
  });
  const festgeschrieben = async (kunde: string, unitPrice: number, mehr: object = {}) => {
    const { id } = await invoices.createDraft(actor, eingabe(kunde, unitPrice, mehr));
    return invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
  };
  const andererKunde = async () => (await contacts.createContact(actor, { ...basisKontakt, kundennummer: "10002", name: "Südwerk GmbH" })).id;
  /** Speichert wie der Editor; ohne `user` als „vertrieb“ */
  const speichere = (draft: object, id: string | null = null, user: object = context.user): Promise<{ id: string }> =>
    (fns.saveInvoiceDraft as unknown as Fn)({ data: { id, draft }, context: { user } });
  const inhaber = { id: actor, role: "inhaber", name: "I" };

  it("nennt beim Speichern keine Nummer einer Rechnung, die sich nicht abziehen lässt", async () => {
    const gewoehnlich = await festgeschrieben(contactId, 777_77);
    const abgezogen = await festgeschrieben(contactId, 100_00, { variant: "abschlag" });
    const schluss = await festgeschrieben(contactId, 500_00, { variant: "schluss", deducts: [abgezogen.id] });
    for (const id of [gewoehnlich.id, abgezogen.id]) {
      const fehler: Error = await speichere(eingabe(contactId, 900_00, { variant: "schluss", deducts: [id] })).then(
        () => expect.unreachable(),
        (e) => e,
      );
      expect(fehler.message).toMatch(/lässt sich nicht abziehen/);
      for (const { number } of [gewoehnlich, abgezogen, schluss]) expect(fehler.message).not.toContain(number);
    }
    // Der Inhaber erfährt weiter, welche Rechnung im Weg ist
    await expect(speichere(eingabe(contactId, 900_00, { variant: "schluss", deducts: [abgezogen.id] }), null, inhaber)).rejects.toThrow(schluss.number!);
  }, 60_000);

  it("zieht offene Abschläge des Kunden ab, auch beim erneuten Speichern", async () => {
    const abschlag = await festgeschrieben(contactId, 100_00, { variant: "abschlag" });
    const draft = eingabe(contactId, 900_00, { variant: "schluss", deducts: [abschlag.id] });
    const { id } = await speichere(draft);
    await speichere(draft, id);
    expect((await hole(id)).deducts).toEqual([{ id: abschlag.id, number: abschlag.number }]);
    await expect(speichere({ ...draft, contactId: await andererKunde() }, id)).rejects.toThrow("anderen Kunden");
  }, 60_000);

  it("setzt keinen Bezug auf eine ersetzte Rechnung, behält aber einen vorhandenen", async () => {
    const [erste, zweite] = [await festgeschrieben(contactId, 100_00), await festgeschrieben(contactId, 100_00)];
    const mitBezug = (replacesInvoiceId: string | null) => eingabe(contactId, 100_00, { replacesInvoiceId });
    await expect(speichere(mitBezug(erste.id))).rejects.toThrow("nur der Inhaber");
    const { id } = await speichere(mitBezug(null));
    await expect(speichere(mitBezug(erste.id), id)).rejects.toThrow("nur der Inhaber");
    expect((await hole(id)).replaces).toBeNull();

    await speichere(mitBezug(erste.id), id, inhaber);
    await speichere(mitBezug(erste.id), id);
    // Der Editor schickt den Bezug nicht mit; er bleibt am Entwurf
    await speichere(eingabe(contactId, 100_00), id);
    expect((await hole(id)).replaces.id).toBe(erste.id);
    await expect(speichere(mitBezug(zweite.id), id)).rejects.toThrow("nur der Inhaber");
  }, 60_000);

  /** Festgeschriebener Lieferschein, den noch keine Position abrechnet */
  const lieferschein = async (kunde: string) => {
    const rechnung = await festgeschrieben(kunde, 100_00);
    const { id } = await invoices.createInvoiceDeliveryNoteDraft(actor, rechnung.id, "2026-09-02");
    const { number } = await invoices.finalizeDeliveryNote(actor, id);
    return { id, number };
  };
  const mitLieferschein = (deliveryNoteId: string | null) => eingabe(contactId, 100_00, { lines: [{ ...position, unitPrice: 100_00, deliveryNoteId }] });

  it("ordnet keinen Lieferschein neu zu und nennt dabei weder dessen Nummer noch die Rechnung", async () => {
    const [frei, abgerechnet, fremd] = [await lieferschein(contactId), await lieferschein(contactId), await lieferschein(await andererKunde())];
    const entwurfMit = await speichere(mitLieferschein(abgerechnet.id), null, inhaber);
    const { number } = await invoices.finalizeInvoice(actor, entwurfMit.id, kleinunternehmerStand);
    const { id } = await speichere(mitLieferschein(null));
    for (const note of [frei, abgerechnet, fremd]) {
      for (const ziel of [null, id]) {
        const fehler: Error = await speichere(mitLieferschein(note.id), ziel).then(
          () => expect.unreachable(),
          (e) => e,
        );
        expect(fehler.message).toMatch(/nur der Inhaber/);
        expect(fehler.message).not.toContain(note.number);
        expect(fehler.message).not.toContain(number);
      }
    }
  }, 60_000);

  it("speichert einen Entwurf mit Lieferschein weiter und kann dessen Position entfernen", async () => {
    const { id } = await speichere(mitLieferschein((await lieferschein(contactId)).id), null, inhaber);
    const [zeile] = await sql`select delivery_note_id from invoice_lines where invoice_id = ${id}`;
    await speichere(mitLieferschein(zeile!.delivery_note_id), id);
    expect((await hole(id)).lines[0].deliveryNoteId).toBe(zeile!.delivery_note_id);
    await speichere(mitLieferschein(null), id);
    expect((await hole(id)).lines[0].deliveryNoteId).toBeNull();
  }, 60_000);

  describe("Kontakt, der kein Kunde ist", () => {
    const NEUTRAL = "Dieser Kontakt lässt sich nicht wählen. Bitte wähle einen Kunden.";
    const angebot = (kunde: string) => ({
      contactId: kunde,
      issueDate: "2026-09-01",
      validUntil: "2026-09-30",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines: [],
    });
    const speichereAngebot = async (draft: object, id: string | null = null, user: object = context.user): Promise<{ id: string }> =>
      ((await import("./quotes.ts")).saveQuoteDraft as unknown as Fn)({ data: { id, draft }, context: { user } });
    const unbekannt = "00000000-0000-4000-8000-000000000000";

    it.each([
      ["Rechnung", (kunde: string) => eingabe(kunde, 100_00), speichere],
      ["Angebot", angebot, speichereAngebot],
    ] as const)(
      "nennt %s seinen Namen nicht, behält aber den gespeicherten",
      async (_, draft, sichern) => {
        const lieferant = (await lieferantAnlegen()).id;
        const { id } = await sichern(draft(contactId));
        for (const kontakt of [lieferant, unbekannt]) {
          for (const ziel of [null, id]) await expect(sichern(draft(kontakt), ziel)).rejects.toThrow(NEUTRAL);
        }
        await expect(sichern(draft(lieferant), id, inhaber)).rejects.toThrow("Geheimlieferant AG");

        await sql`update contacts set is_customer = false, is_supplier = true where id = ${contactId}`;
        expect((await sichern(draft(contactId), id)).id).toBe(id);
      },
      60_000,
    );

    it("nennt das Abrechnen von Zeiteinträgen seinen Namen nicht", async () => {
      const { billEntries, billManyEntries } = await import("./leistungen.ts");
      const auswahl = { contactId: (await lieferantAnlegen()).id, entryIds: [unbekannt] };
      await expect((billEntries as unknown as Fn)({ data: auswahl, context })).rejects.toThrow("nicht mehr offen");
      const [ergebnis] = await (billManyEntries as unknown as Fn)({ data: { kunden: [auswahl] }, context });
      expect(ergebnis.error).toMatch(/nicht mehr offen/);
    }, 60_000);
  });

  it("nennt in der Vorschau keinen Lieferschein", async () => {
    const { id, number } = await lieferschein(contactId);
    const text = await vorschau({ contactId, lines: [{ ...position, unitPrice: 100_00, deliveryNoteId: id }] });
    expect(text).toContain("Verlegen");
    expect(text).not.toContain(number);
  }, 60_000);

  it("nennt in der Vorschau nur Abschläge, die der Editor für diesen Kunden anbietet", async () => {
    const anderer = await andererKunde();
    const blatt = async (deductionOf: string) =>
      (
        await vorschau({
          contactId,
          variant: "schluss",
          lines: [
            { ...position, unitPrice: 10_000_00 },
            { ...position, arbeitskosten: false, unitPrice: -1, deductionOf },
          ],
        })
      ).replace(/\s+/g, " ");
    // Je 777,77 € netto, 925,55 € brutto Arbeitskosten: eine gewöhnliche Rechnung, der Abschlag eines anderen Kunden, der eigene
    expect(await blatt((await festgeschrieben(contactId, 777_77)).id)).not.toContain("925,55");
    expect(await blatt((await festgeschrieben(anderer, 777_77, { variant: "abschlag" })).id)).not.toContain("925,55");
    expect(await blatt((await festgeschrieben(contactId, 777_77, { variant: "abschlag" })).id)).toContain("925,55");
  }, 60_000);
});
