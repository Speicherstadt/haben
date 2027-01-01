import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Stundennachweis als Anhang (#417, Teil 3): Eine Rechnung aus „Abrechnen“ bekommt beim Festschreiben das PDF ihrer
 * Leistungseinträge als Anhang, mit der Rechnung gesperrt; ob er mitgeht, wählt man beim Versand. Die E-Rechnung bleibt
 * unverändert. Vorher lässt er sich zum Entwurf ansehen (#2397). Alle Daten sind erfunden.
 */

/** Was die Builder des Nachweises bekommen haben; das PDF selbst prüft packages/dokumente (stundennachweis.test.ts) */
const seen = vi.hoisted(() => ({ final: [] as unknown[], draft: [] as unknown[] }));

vi.mock("@haben/dokumente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@haben/dokumente")>();
  return {
    ...original,
    timesheetPdf: (doc: Parameters<typeof original.timesheetPdf>[0]) => {
      seen.final.push(doc);
      return original.timesheetPdf(doc);
    },
    buildTimesheetDraftPdf: (doc: Parameters<typeof original.buildTimesheetDraftPdf>[0]) => {
      seen.draft.push(doc);
      return original.buildTimesheetDraftPdf(doc);
    },
  };
});

/** Angemeldetes Konto für die API-Route; ohne echte Sitzung (Better Auth) */
const session = vi.hoisted(() => ({ role: "inhaber" as "inhaber" | "steuerberatung" }));
vi.mock("../../auth.ts", () => ({
  auth: () => ({
    api: {
      getSession: async () => ({
        session: { createdAt: new Date() },
        user: { id: "konto", name: "Konto", email: "konto@example.com", role: session.role },
      }),
    },
  }),
}));

describe.skipIf(!testDatabaseUrl)("Stundennachweis als Anhang (Postgres, #417)", () => {
  let sql: postgres.Sql;
  let entries: typeof import("../leistungen/service-entries.ts");
  let abrechnen: typeof import("../leistungen/abrechnen.ts");
  let invoices: typeof import("./index.ts");
  let attachments: typeof import("./attachments.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let drafts: typeof import("./draft-pdf.ts");
  const actor = "test-user";
  const heute = "2026-04-01";
  let kunde: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    entries = await import("../leistungen/service-entries.ts");
    abrechnen = await import("../leistungen/abrechnen.ts");
    invoices = await import("./index.ts");
    attachments = await import("./attachments.ts");
    contacts = await import("../stammdaten/contacts.ts");
    drafts = await import("./draft-pdf.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    seen.final.length = 0;
    seen.draft.length = 0;
    session.role = "inhaber";
    await leeren(sql)`truncate service_entries, invoice_attachments, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Nordwerk Software GmbH",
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
    await sql`update contacts set hourly_rate_cents = 9500 where id = ${id}`;
    kunde = id;
  });

  /** Zwei Einträge zu 95 €, abgerechnet zu einem Entwurf; liefert dessen ID. Abrechenbar 90 + 100 = 190 Minuten */
  async function entwurfAusLeistungen(): Promise<string> {
    await entries.createServiceEntry(actor, { contactId: kunde, workedOn: "2026-03-02", minutes: 90, description: "Konzept Datenmodell" });
    // Abrechenbar weniger als erfasst: Nachweis und Abgleich zählen wie die Position die abrechenbare Dauer
    await entries.createServiceEntry(actor, { contactId: kunde, workedOn: "2026-03-03", minutes: 150, billableMinutes: 100, description: "Umsetzung Import" });
    const offen = (await entries.listServiceEntries({ contactId: kunde, status: "offen" })).map((e) => e.id);
    return (await abrechnen.billServiceEntries(actor, { contactId: kunde, entryIds: offen }, heute)).invoiceId;
  }

  /** Entwurf von Hand, ohne Leistungseinträge */
  async function entwurfOhneLeistungen() {
    return invoices.createDraft(actor, {
      ...(await invoices.newDraftDefaults(heute)),
      contactId: kunde,
      lines: [{ description: "Beratung", quantity: 1000, unit: "Std.", unitPrice: 9500, taxRate: 0 }],
    });
  }

  it("hängt beim Festschreiben den Stundennachweis als PDF an; er ist mit der Rechnung gesperrt, die E-Rechnung bleibt ohne Anlage", async () => {
    const id = await entwurfAusLeistungen();
    expect(await attachments.listInvoiceAttachments(id)).toEqual([]);
    const final = await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    const [anhang, ...weitere] = await attachments.listInvoiceAttachments(id);
    expect(weitere).toEqual([]);
    expect(anhang!.filename).toBe(`Stundennachweis-${final.number}.pdf`);
    const datei = await attachments.loadInvoiceAttachment(anhang!.id);
    expect(datei?.mimeType).toBe("application/pdf");
    expect(datei!.bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    await expect(attachments.removeInvoiceAttachment(actor, id, anhang!.id)).rejects.toThrow();
    const [zeile] = await sql`select xml from invoices where id = ${id}`;
    expect(zeile!.xml).not.toContain("AdditionalReferencedDocument");
  });

  it("mit „Anhänge in die E-Rechnung“ steht der Nachweis als rechnungsbegründende Unterlage im XML, dieselbe Datei wie der Anhang (#1279)", async () => {
    const id = await entwurfAusLeistungen();
    await sql`update invoices set attachments_in_einvoice = true where id = ${id}`;
    const final = await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    const [anhang] = await attachments.listInvoiceAttachments(id);
    const datei = await attachments.loadInvoiceAttachment(anhang!.id);
    const [zeile] = await sql`select xml from invoices where id = ${id}`;
    const xml = String(zeile!.xml).replace(/>\s+</g, "><");
    expect(xml).toContain(
      `<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>Anlage 1</ram:IssuerAssignedID><ram:TypeCode>916</ram:TypeCode><ram:Name>Stundennachweis-${final.number}</ram:Name><ram:AttachmentBinaryObject mimeCode="application/pdf" filename="Stundennachweis-${final.number}.pdf">${datei!.bytes.toString("base64")}</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument>`,
    );
  });

  it("beim Versand wählbar wie jeder andere Anhang", async () => {
    const id = await entwurfAusLeistungen();
    await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    const [anhang] = await attachments.listInvoiceAttachments(id);
    expect((await attachments.attachmentsForMail(id, [anhang!.id])).map((a) => [a.filename, a.contentType])).toEqual([[anhang!.filename, "application/pdf"]]);
    expect(await attachments.attachmentsForMail(id, [])).toEqual([]);
  });

  it("eine Rechnung ohne Leistungseinträge bekommt keinen Nachweis", async () => {
    const draft = await entwurfOhneLeistungen();
    await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand, { nullsatz: true });
    expect(await attachments.listInvoiceAttachments(draft.id)).toEqual([]);
  });

  it("widersprechen die Positionen den Leistungen, lässt sich nicht festschreiben, bis sie wieder passen", async () => {
    const id = await entwurfAusLeistungen();
    // 190 Minuten sind 3,167 Std.; in der Position von Hand auf 3 Std. gesetzt
    await sql`update invoice_lines set quantity = 3000 where invoice_id = ${id} and unit = 'Std.'`;
    const meldung = /Stundennachweis passt nicht zu den Positionen: 3,167 Std\. zu 95,00\s€ in den Leistungen, 3 Std\. auf der Rechnung/;
    expect((await invoices.finalizeIssues(id)).join(" ")).toMatch(meldung);
    await expect(invoices.finalizeInvoice(actor, id, kleinunternehmerStand)).rejects.toThrow(meldung);
    expect(await attachments.listInvoiceAttachments(id)).toEqual([]);
    await sql`update invoice_lines set quantity = 3167 where invoice_id = ${id} and unit = 'Std.'`;
    expect((await invoices.finalizeInvoice(actor, id, kleinunternehmerStand)).status).toBe("final");
  });

  it("ist kein Platz mehr für einen weiteren Anhang, sagt das Festschreiben es vorher", async () => {
    const id = await entwurfAusLeistungen();
    for (let i = 0; i < 10; i++) {
      const pdf = Buffer.from(`%PDF-1.4\n% Anhang ${i}\n%%EOF\n`);
      await attachments.addInvoiceAttachment(actor, id, { filename: `anhang-${i}.pdf`, bytes: pdf });
    }
    expect((await invoices.finalizeIssues(id)).join(" ")).toMatch(/Für den Stundennachweis ist kein Platz: höchstens 10 Anhänge je Rechnung/);
  });

  it("ohne Leistungseinträge braucht es keinen Platz: zehn Anhänge von Hand hindern das Festschreiben nicht", async () => {
    const draft = await entwurfOhneLeistungen();
    for (let i = 0; i < 10; i++) {
      const pdf = Buffer.from(`%PDF-1.4\n% Anhang ${i}\n%%EOF\n`);
      await attachments.addInvoiceAttachment(actor, draft.id, { filename: `anhang-${i}.pdf`, bytes: pdf });
    }
    expect(await invoices.finalizeIssues(draft.id)).toEqual([]);
    expect((await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand, { nullsatz: true })).status).toBe("final");
    expect(await attachments.listInvoiceAttachments(draft.id)).toHaveLength(10);
  });

  it("in der Sprache der Rechnung: ein Kunde mit Englisch bekommt den Timesheet", async () => {
    // Abrechnen übernimmt die Sprache des Kontakts in den Entwurf, der Nachweis die der Rechnung
    await sql`update contacts set language = 'en' where id = ${kunde}`;
    const id = await entwurfAusLeistungen();
    const final = await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    expect(final.language).toBe("en");
    expect((await attachments.listInvoiceAttachments(id)).map((a) => a.filename)).toEqual([`Timesheet-${final.number}.pdf`]);
  });

  it("eine Korrektur übernimmt den Nachweis der Rechnung und legt beim Festschreiben keinen zweiten an", async () => {
    const id = await entwurfAusLeistungen();
    await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
    const [nachweis] = await attachments.listInvoiceAttachments(id);
    const korrektur = await invoices.createCorrection(actor, id, heute);
    expect((await attachments.listInvoiceAttachments(korrektur.id)).map((a) => a.sha256)).toEqual([nachweis!.sha256]);
    // Teilkorrektur: Über den ganzen, unbezahlten Betrag wäre sie ein Storno (correction-checks.ts)
    await sql`update invoice_lines set quantity = quantity / 2 where invoice_id = ${korrektur.id}`;
    await invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand);
    expect((await attachments.listInvoiceAttachments(korrektur.id)).map((a) => a.sha256)).toEqual([nachweis!.sha256]);
  });

  describe("Von und Bis (#2572)", () => {
    const mitZeit = () => ({ contactId: kunde, workedOn: "2026-03-02", startMinute: 540, endMinute: 630, description: "Konzept Datenmodell" });
    const abgerechnet = async () => {
      const id = await entries.createServiceEntry(actor, mitZeit());
      const { invoiceId } = await abrechnen.billServiceEntries(actor, { contactId: kunde, entryIds: [id] }, heute);
      return { id, invoiceId };
    };
    const aendern = (id: string) =>
      sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', ${actor}, true)`;
        await tx`update service_entries set start_minute = 600, end_minute = 690 where id = ${id}`;
      });

    it("der Nachweis bekommt die Uhrzeiten, die Einträge eines Tages nach Beginn", async () => {
      const spaet = await entries.createServiceEntry(actor, { ...mitZeit(), startMinute: 840, endMinute: 900 });
      const frueh = await entries.createServiceEntry(actor, mitZeit());
      const ohne = await entries.createServiceEntry(actor, { contactId: kunde, workedOn: "2026-03-02", minutes: 30 });
      const { invoiceId } = await abrechnen.billServiceEntries(actor, { contactId: kunde, entryIds: [spaet, frueh, ohne] }, heute);
      await invoices.finalizeInvoice(actor, invoiceId, kleinunternehmerStand);
      expect((seen.final[0] as { entries: { startMinute: number | null }[] }).entries.map((e) => e.startMinute)).toEqual([540, 840, null]);
      expect((await abrechnen.serviceEntriesOfInvoice(invoiceId)).map((e) => [e.startMinute, e.endMinute])).toEqual([
        [540, 630],
        [840, 900],
        [null, null],
      ]);
    });

    it("sind nach dem Festschreiben gesperrt, auch an der Anwendung vorbei, und nach dem Storno wieder frei", async () => {
      const { id, invoiceId } = await abgerechnet();
      await invoices.finalizeInvoice(actor, invoiceId, kleinunternehmerStand);
      await expect(aendern(id)).rejects.toThrow(/unveränderlich/);
      await expect(entries.updateServiceEntry(actor, id, { ...mitZeit(), startMinute: 600, endMinute: 690 })).rejects.toThrow(/Storno/);
      await entries.upsertExternalServiceEntry(actor, { ...mitZeit(), source: "kimai", externalId: "neu" });
      await invoices.cancelInvoice(actor, invoiceId, heute);
      await aendern(id);
      expect(await entries.getServiceEntry(id)).toMatchObject({ startMinute: 600, endMinute: 690 });
    });

    it("stehen weder in der Rechnungsposition noch in der E-Rechnung", async () => {
      const { invoiceId } = await abgerechnet();
      await invoices.finalizeInvoice(actor, invoiceId, kleinunternehmerStand);
      const [zeile] = await sql`select xml from invoices where id = ${invoiceId}`;
      const positionen = await sql`select description from invoice_lines where invoice_id = ${invoiceId}`;
      expect(zeile!.xml).toContain("CrossIndustryInvoice");
      expect(`${zeile!.xml} ${positionen.map((p) => p.description).join(" ")}`).not.toMatch(/9:00|10:30/);
    });
  });

  describe("zum Entwurf ansehen (#2397)", () => {
    const festschreibetag = "2026-04-08";

    beforeEach(() => {
      vi.setSystemTime(new Date(`${festschreibetag}T10:00:00Z`));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const get = async (id: string, query = "") => {
      const { Route } = await import("../../../routes/api/entwurf/stundennachweis.$id.ts");
      const handlers = (Route.options.server as { handlers: { GET: (ctx: { request: Request; params: { id: string } }) => Promise<Response> } }).handlers;
      return handlers.GET({ request: new Request(`http://localhost/api/entwurf/stundennachweis/${id}${query}`), params: { id } });
    };

    /** Was ein Nachweis zum Ansehen nicht anlegen darf */
    const untouched = async (id: string) => ({
      attachments: (await sql`select count(*)::int as n from invoice_attachments`)[0]!.n,
      journal: (await sql`select count(*)::int as n from journal_entries`)[0]!.n,
      counters: (await sql`select count(*)::int as n from invoice_number_counters`)[0]!.n,
      invoice: (await sql`select status, number, pdf, updated_at from invoices where id = ${id}`)[0],
    });

    it("PDF mit den Einträgen des Entwurfs, ohne Nummer; gespeichert wird nichts", async () => {
      const id = await entwurfAusLeistungen();
      const before = await untouched(id);
      const file = await drafts.timesheetDraftPdf(id);
      expect(file?.filename).toBe(`Stundennachweis-Entwurf-${festschreibetag}.pdf`);
      expect(Buffer.from(file!.pdf).subarray(0, 5).toString("latin1")).toBe("%PDF-");
      const doc = seen.draft.at(-1) as { entries: { minutes: number; description: string }[]; buyer: { name: string } };
      expect(doc).not.toHaveProperty("number");
      expect(doc.buyer.name).toBe("Nordwerk Software GmbH");
      // Abrechenbare Dauer wie beim Festschreiben: 150 erfasst, 100 abrechenbar
      expect(doc.entries.map((e) => [e.description, e.minutes])).toEqual([
        ["Konzept Datenmodell", 90],
        ["Umsetzung Import", 100],
      ]);
      expect(await untouched(id)).toEqual(before);
      expect(before.invoice).toMatchObject({ status: "draft", number: null, pdf: null });
    });

    it("Inhalt wie beim Festschreiben: Einträge, Absender, Sprache, Datum und Gestaltung", async () => {
      await sql`update contacts set language = 'en' where id = ${kunde}`;
      const id = await entwurfAusLeistungen();
      expect((await drafts.timesheetDraftPdf(id))?.filename).toBe(`Timesheet-Draft-${festschreibetag}.pdf`);
      await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
      const { buyer: draftBuyer, ...draft } = seen.draft.at(-1) as { buyer: { name: string } };
      const { buyer: finalBuyer, number: _nummer, ...final } = seen.final.at(-1) as { buyer: { name: string }; number: string };
      expect(draft).toEqual(final);
      expect(draft).toMatchObject({ language: "en", issueDate: festschreibetag });
      // Beim Festschreiben bekommt der Empfänger noch die Kundennummer, der Name bleibt
      expect(draftBuyer.name).toBe(finalBuyer.name);
    });

    it("Absender mit dem Zahlungskonto des Entwurfs wie beim Festschreiben (#1887)", async () => {
      const [konto] = await sql`insert into bankverbindungen (bezeichnung, iban, bank) values ('Projektkonto', 'DE02120300000000202051', 'Deutsche Kreditbank')
        returning id`;
      try {
        const id = await entwurfAusLeistungen();
        await sql`update invoices set bankverbindung_id = ${konto!.id} where id = ${id}`;
        await drafts.timesheetDraftPdf(id);
        await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
        const draft = seen.draft.at(-1) as { seller: { iban: string } };
        expect(draft.seller).toMatchObject({ iban: "DE02120300000000202051", bank: "Deutsche Kreditbank" });
        expect(draft.seller).toEqual((seen.final.at(-1) as { seller: unknown }).seller);
      } finally {
        await sql`delete from bankverbindungen where id = ${konto!.id}`;
      }
    });

    it("keiner ohne Einträge, zur festgeschriebenen Rechnung oder ohne Entwurf", async () => {
      const ohne = await entwurfOhneLeistungen();
      expect(await drafts.timesheetDraftPdf(ohne.id)).toBeNull();
      const id = await entwurfAusLeistungen();
      await invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
      expect(await drafts.timesheetDraftPdf(id)).toBeNull();
      expect(await drafts.timesheetDraftPdf("00000000-0000-4000-8000-000000000000")).toBeNull();
      expect(seen.draft).toEqual([]);
    });

    it("die Route liefert das PDF nur dem Inhaber, ohne Einträge 404", async () => {
      const id = await entwurfAusLeistungen();
      const ok = await get(id);
      expect(ok.status).toBe(200);
      expect(ok.headers.get("Content-Type")).toBe("application/pdf");
      expect(ok.headers.get("Content-Disposition")).toContain("inline");
      session.role = "steuerberatung";
      expect((await get(id)).status).toBe(403);
      session.role = "inhaber";
      const ohne = await entwurfOhneLeistungen();
      expect((await get(ohne.id)).status).toBe(404);
    });

    it("die Route: ohne Kunde 409 mit der Meldung, ohne gültige Id 404, mit ?download als Datei", async () => {
      const id = await entwurfAusLeistungen();
      const datei = await get(id, "?download");
      expect(datei.status).toBe(200);
      expect(datei.headers.get("Content-Disposition")).toBe(`attachment; filename*=UTF-8''Stundennachweis-Entwurf-${festschreibetag}.pdf`);
      // Einen Kundenwechsel lehnt updateDraft ab (leistungen-kunde.ts); ohne Kunde gibt es nur Entwürfe von vorher
      await sql`update invoices set contact_id = null where id = ${id}`;
      const ohneKunde = await get(id);
      expect(ohneKunde.status).toBe(409);
      expect(await ohneKunde.text()).toBe("Für das Entwurfs-PDF fehlt noch der Kunde.");
      expect((await get("keine-uuid")).status).toBe(404);
    });
  });
});
