import type postgres from "postgres";
import type { DeliveryNoteDocument } from "@haben/dokumente";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const seen = vi.hoisted(() => ({ notes: [] as DeliveryNoteDocument[] }));
vi.mock("@haben/dokumente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@haben/dokumente")>();
  return {
    ...original,
    buildDeliveryNotePdf: (doc: DeliveryNoteDocument) => {
      seen.notes.push(doc);
      return original.buildDeliveryNotePdf(doc);
    },
  };
});

/** Lieferschein als eigener Beleg zur festgeschriebenen Auftragsbestätigung (#2479, Entscheidungen in #1572) */
describe.skipIf(!testDatabaseUrl)("Lieferscheine (Postgres)", () => {
  let notes: typeof import("./delivery-notes.ts");
  let quotes: typeof import("./quotes.ts");
  let confirmations: typeof import("./order-confirmations.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;
  const lager = { name: "Nordwerk Lager Süd", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
  const lines = [
    { description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk." as const, unitPrice: 25_000, taxRate: 1900 as const },
    { description: "Montagesatz", quantity: 4_000, unit: "Stk." as const, unitPrice: 3_500, taxRate: 1900 as const },
  ];

  beforeAll(async () => {
    sql = await setupTestDb();
    notes = await import("./delivery-notes.ts");
    quotes = await import("./quotes.ts");
    confirmations = await import("./order-confirmations.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, order_confirmations, quote_choices, quote_lines, quotes,
      quote_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    contactId = (
      await contacts.createContact(actor, {
        kundennummer: "",
        name: "Nordwerk Software GmbH",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;
    seen.notes.length = 0;
  });

  /** Direkte Bestätigung ohne Angebot */
  async function bestaetigung() {
    const { confirmation } = await confirmations.createOrderConfirmation(
      actor,
      confirmations.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", lines }),
      "2026-10-02",
      {
        id: crypto.randomUUID(),
      },
    );
    return confirmation;
  }

  /** Bestätigung aus einem angenommenen Angebot mit abweichender Lieferanschrift und nicht gewählter optionaler Position */
  async function ausAngebot() {
    const draft = await quotes.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      deliveryAddress: lager,
      lines: [...lines, { description: "Wartungsvertrag", quantity: 1_000, unit: "Psch.", unitPrice: 50_000, taxRate: 1900, kind: "optional" }],
    } as never);
    const quote = await quotes.finalizeQuote(actor, draft.id);
    await quotes.setQuoteDecision(actor, quote.id, "angenommen");
    // Die Bestätigung liegt frühestens am Tag der Annahme (#2499)
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    const { confirmation } = await confirmations.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-02", { id: crypto.randomUUID() });
    return { quote, confirmation };
  }

  const mengen = async (id: string) => (await notes.getDeliveryNote(id))!.lines.map((l) => [l.position, l.description, l.ordered, l.delivered, l.quantity]);

  it("Entwurf mit den Positionen der Bestätigung und der Restmenge", async () => {
    await expect(notes.createDeliveryNoteDraft(actor, crypto.randomUUID(), "2026-10-05")).rejects.toThrow(/nicht gefunden/);
    const { confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    expect(await notes.getDeliveryNote(id)).toMatchObject({
      status: "draft",
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      confirmation: { id: confirmation.id, number: "AB-2026-001" },
    });
    // Die nicht gewählte optionale Position steht nicht in der Bestätigung
    expect(await mengen(id)).toEqual([
      [1, "Steuergerät SG-200", 10_000, 0, 10_000],
      [2, "Montagesatz", 4_000, 0, 4_000],
    ]);
  });

  it("Festschreiben: eigene Nummer je Jahr, PDF gespeichert, unveränderlich; nur festgeschriebene zählen als geliefert", async () => {
    const { confirmation } = await ausAngebot();
    const first = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, first.id, {
      issueDate: "2026-10-06",
      deliveryDate: "2026-10-06",
      note: "Teillieferung",
      lines: [
        { position: 1, quantity: 6_000 },
        { position: 2, quantity: 0 },
      ],
    });
    // Ein Entwurf liefert noch nichts
    const zweiter = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    expect((await mengen(zweiter.id)).map((l) => l[3])).toEqual([0, 0]);
    await notes.deleteDeliveryNoteDraft(actor, zweiter.id);

    expect(await notes.finalizeDeliveryNote(actor, first.id)).toEqual({ id: first.id, number: "LS-2026-001" });
    expect(await sql`select 1 from delivery_note_drafts`).toHaveLength(0);
    const [row] = await sql`select number, order_confirmation_id, contact_id, document, pdf from delivery_notes`;
    expect(row).toMatchObject({ number: "LS-2026-001", order_confirmation_id: confirmation.id, contact_id: contactId });
    expect(
      Buffer.from(row!.pdf as Buffer)
        .subarray(0, 5)
        .toString(),
    ).toBe("%PDF-");
    // Position ohne Menge steht nicht darauf; die übrigen behalten die Nummer der Bestätigung
    expect(row!.document.lines).toEqual([expect.objectContaining({ position: 1, description: "Steuergerät SG-200", quantity: 6_000 })]);
    await expect(sql`update delivery_notes set number = 'LS-2026-099'`).rejects.toThrow();
    await expect(sql`delete from delivery_notes`).rejects.toThrow();
    await expect(notes.updateDeliveryNoteDraft(actor, first.id, { issueDate: "2026-10-06", deliveryDate: "2026-10-06", note: "", lines: [] })).rejects.toThrow(
      /nicht gefunden|festgeschrieben/,
    );
    expect(await notes.getDeliveryNote(crypto.randomUUID())).toBeNull();
    expect((await notes.deliveryNoteFile(first.id)).filename).toBe("Lieferschein-LS-2026-001.pdf");

    // Bezug zur Bestätigung, eigene Nummer und die Lieferanschrift aus dem Angebot im PDF
    expect(seen.notes.at(-1)).toMatchObject({
      number: "LS-2026-001",
      reference: { kind: "auftragsbestaetigung", number: "AB-2026-001", issueDate: "2026-10-02" },
      deliveryAddress: { name: "Nordwerk Lager Süd", ort: "München" },
      note: "Teillieferung",
    });

    // Der nächste Entwurf schlägt den Rest vor; neues Jahr, neuer Zähler
    const next = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-12-30");
    expect(await mengen(next.id)).toEqual([
      [1, "Steuergerät SG-200", 10_000, 6_000, 4_000],
      [2, "Montagesatz", 4_000, 0, 4_000],
    ]);
    await notes.updateDeliveryNoteDraft(actor, next.id, {
      issueDate: "2027-01-04",
      deliveryDate: "2027-01-04",
      note: "",
      lines: [{ position: 1, quantity: 4_000 }],
    });
    expect((await notes.finalizeDeliveryNote(actor, next.id)).number).toBe("LS-2027-001");
    expect((await notes.listDeliveryNotes({ confirmationId: confirmation.id })).map((n) => [n.number, n.status])).toEqual([
      ["LS-2027-001", "final"],
      ["LS-2026-001", "final"],
    ]);
    expect(await notes.listDeliveryNotes({ quoteId: confirmation.quoteId! })).toHaveLength(2);
  });

  it("Die Antwort zum Angebot bleibt, sobald ein Lieferschein festgeschrieben ist", async () => {
    const { quote, confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    // Ein Entwurf hält die Antwort nicht fest
    await quotes.setQuoteDecision(actor, quote.id, "angenommen");
    await notes.finalizeDeliveryNote(actor, id);
    for (const decision of [null, "abgelehnt"] as const) {
      await expect(quotes.setQuoteDecision(actor, quote.id, decision)).rejects.toThrow(/Lieferschein LS-2026-001/);
    }
    expect((await quotes.getQuote(quote.id))!.quote.decision).toBe("angenommen");
  });

  it("schreibt keinen Lieferschein fest, wenn die Annahme des Angebots zurückgenommen ist", async () => {
    const { quote, confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    // Mit nur einem Entwurf lässt sich die Antwort noch zurücknehmen
    await quotes.setQuoteDecision(actor, quote.id, null);
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/angenommen/);
    expect(await sql`select 1 from delivery_notes`).toHaveLength(0);
  });

  it("zwei gleichzeitig festgeschriebene Lieferscheine bekommen fortlaufende Nummern", async () => {
    const confirmation = await bestaetigung();
    const a = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    const b = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    const numbers = await Promise.all([notes.finalizeDeliveryNote(actor, a.id), notes.finalizeDeliveryNote(actor, b.id)]);
    expect(numbers.map((n) => n.number).sort()).toEqual(["LS-2026-001", "LS-2026-002"]);
  });

  it("geliefert zählt je Auftragsbestätigung, nicht über alle", async () => {
    const erste = await bestaetigung();
    const zweite = await bestaetigung();
    const { id } = await notes.createDeliveryNoteDraft(actor, erste.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 3_000 }],
    });
    await notes.finalizeDeliveryNote(actor, id);
    const andere = await notes.createDeliveryNoteDraft(actor, zweite.id, "2026-10-06");
    expect((await mengen(andere.id)).map((l) => [l[3], l[4]])).toEqual([
      [0, 10_000],
      [0, 4_000],
    ]);
  });

  it("Lieferdatum ist bei einer Bestätigung nur mit „Leistung ab“ der Leistungstag, nicht der Tag des Anlegens", async () => {
    const { confirmation } = await confirmations.createOrderConfirmation(
      actor,
      confirmations.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", serviceFrom: "2026-10-03", lines }),
      "2026-10-02",
      { id: crypto.randomUUID() },
    );
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-20");
    expect((await notes.getDeliveryNote(id))!.deliveryDate).toBe("2026-10-03");
  });

  it("Nummer im Format aus den Einstellungen", async () => {
    const confirmation = await bestaetigung();
    await sql`update company set delivery_note_number_format = 'L{JJ}{MM}-{NNNN}' where id = 1`;
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    expect((await notes.finalizeDeliveryNote(actor, id)).number).toBe("L2610-0001");
  });

  it("Übermenge ist ein Hinweis mit Restmenge, keine Sperre", async () => {
    const confirmation = await bestaetigung();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 11_000 }],
    });
    expect((await notes.getDeliveryNote(id))!.overDeliveries).toEqual([{ position: 1, remainder: 10_000, quantity: 11_000 }]);
    expect((await notes.finalizeDeliveryNote(actor, id)).number).toBe("LS-2026-001");
  });

  it("lehnt fremde Positionen und einen Lieferschein ohne Menge ab", async () => {
    const confirmation = await bestaetigung();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await expect(
      notes.updateDeliveryNoteDraft(actor, id, { issueDate: "2026-10-05", deliveryDate: "2026-10-05", note: "", lines: [{ position: 3, quantity: 1_000 }] }),
    ).rejects.toThrow(/gehört nicht zur Auftragsbestätigung/);
    await notes.updateDeliveryNoteDraft(actor, id, { issueDate: "2026-10-05", deliveryDate: "2026-10-05", note: "", lines: [] });
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/Mindestens eine Position/);
  });
});
