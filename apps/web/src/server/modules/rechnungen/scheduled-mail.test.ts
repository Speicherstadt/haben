import { berlinInstant } from "@haben/core";
import nodemailer from "nodemailer";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import type { MailDocument } from "./scheduled-mail.ts";

/* Geplanter Versand (#4062): genau einmal, zur Berliner Stunde, und nie für ein Dokument, das inzwischen überholt ist */
describe.skipIf(!testDatabaseUrl)("E-Mail zu einem gewählten Zeitpunkt (Postgres)", () => {
  let rechnungen: typeof import("./index.ts");
  let mail: typeof import("../mail/mail.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const sent: { to: string; cc?: string; bcc?: string; subject: string; text: string; attachments?: { filename: string }[] }[] = [];
  /** Was der nachgebaute Mailserver während des Versands tut, etwa warten oder scheitern */
  let beimSenden: () => Promise<void> = async () => {};
  let contactId: string;
  let rechnung: MailDocument;

  const jetzt = new Date("2026-05-11T20:40:00Z");
  const termin = { date: "2026-05-12", hour: 8 };
  const faellig = berlinInstant(termin.date, termin.hour)!;
  const spaeter = (stunden: number) => new Date(faellig.getTime() + stunden * 3_600_000);
  const nachricht = { to: "einkauf@nordwerk.example", subject: "Ihre Rechnung", body: "Anbei wie besprochen.", copyToMe: true };
  const lines = [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: 1900 as const }];

  const planen = (doc = rechnung, when = termin) => rechnungen.planMail(actor, doc, nachricht, when, jetzt);
  const lauf = (now = faellig) => rechnungen.runDueScheduledMails(now);
  const stand = async (doc = rechnung, now = jetzt) => rechnungen.scheduledMailOf(doc, now);
  const angebot = async (overrides = {}): Promise<MailDocument> => {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-05-01",
      validUntil: "2026-05-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines,
      ...overrides,
    });
    return { kind: "angebot", id: (await rechnungen.finalizeQuote(actor, draft.id)).id };
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    mail = await import("../mail/mail.ts");
    mail.setMailTransportForTests(() => {
      const transport = nodemailer.createTransport({ jsonTransport: true });
      return {
        sendMail: async (message: (typeof sent)[number]) => {
          await beimSenden();
          sent.push(message);
          return transport.sendMail(message);
        },
      };
    });
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    sent.length = 0;
    beimSenden = async () => {};
    await leeren(sql)`truncate scheduled_mails, mail_log, mail_settings, order_confirmations, quote_lines, quotes, quote_number_counters, journal_lines,
      journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 123456',
              '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    contactId = (
      await stammdaten.createContact(actor, {
        kundennummer: "10001",
        name: "Nordwerk Software GmbH",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "einkauf@nordwerk.example",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;
    await mail.saveMailSettings(actor, {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "rechnung@testfirma.example",
      reminderTo: "max@testfirma.example",
      remindersEnabled: false,
      reminderDays: [],
    });
    const draft = await rechnungen.createDraft(actor, {
      contactId,
      issueDate: "2026-05-11",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines,
    });
    rechnung = { kind: "rechnung", id: (await rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand)).id };
  }, 30_000);

  it("sendet zum Termin genau einmal, mit dem beim Planen gewählten Inhalt, und das Protokoll nennt den tatsächlichen Zeitpunkt", async () => {
    await planen();
    expect(await stand()).toEqual({ status: "planned", note: null, label: "12.05., 8 Uhr", to: nachricht.to });
    await lauf(new Date(faellig.getTime() - 1000));
    expect(sent).toEqual([]);

    const vorher = Date.now();
    expect(await lauf()).toEqual({ sent: 1, dropped: 0, errors: [] });
    expect(sent).toEqual([
      expect.objectContaining({ to: "einkauf@nordwerk.example", subject: "Ihre Rechnung", text: "Anbei wie besprochen.", bcc: "rechnung@testfirma.example" }),
    ]);
    expect(sent[0]!.attachments!.map((a) => a.filename)).toEqual(["Rechnung-2026-001-Testfirma.pdf"]);
    const [log] = await rechnungen.mailsForInvoice(rechnung.id);
    expect(log).toMatchObject({ kind: "rechnung", ok: true, recipient: "einkauf@nordwerk.example" });
    expect(log!.createdAt.getTime()).toBeGreaterThanOrEqual(vorher - 1000);

    // Auch nach einem Neustart und eine Stunde später ist nichts mehr zu tun
    await lauf(spaeter(1));
    expect(sent).toHaveLength(1);
    expect(await stand()).toBeNull();
  });

  it("sendet auch bei zwei gleichzeitigen Läufen nur einmal", async () => {
    await planen();
    beimSenden = () => new Promise((resolve) => setTimeout(resolve, 100));
    const laeufe = await Promise.all([lauf(), lauf(), lauf()]);
    expect(sent).toHaveLength(1);
    expect(laeufe.map((l) => l.sent).sort()).toEqual([0, 0, 1]);
  });

  it("trifft die Berliner Stunde auch an den Tagen der Zeitumstellung", async () => {
    await planen(rechnung, { date: "2026-10-25", hour: 8 });
    await lauf(new Date("2026-10-25T06:59:59Z"));
    expect(sent).toHaveLength(0);
    await lauf(new Date("2026-10-25T07:00:00Z"));
    expect(sent).toHaveLength(1);

    const zweites = await angebot();
    await planen(zweites, { date: "2027-03-28", hour: 8 });
    await lauf(new Date("2027-03-28T05:59:59Z"));
    expect(sent).toHaveLength(1);
    await lauf(new Date("2027-03-28T06:00:00Z"));
    expect(sent).toHaveLength(2);
    await expect(planen(await angebot(), { date: "2027-03-28", hour: 2 })).rejects.toThrow(/Zeitumstellung/);
  });

  it("sendet nach dem Abbrechen nicht mehr; während des Versands geht Abbrechen nicht", async () => {
    await planen();
    await rechnungen.cancelScheduledMail(actor, rechnung);
    await lauf();
    expect(sent).toHaveLength(0);
    expect(await stand()).toBeNull();

    await planen();
    beimSenden = async () => {
      await expect(rechnungen.cancelScheduledMail(actor, rechnung)).rejects.toThrow(/wird gerade gesendet/);
      await expect(planen()).rejects.toThrow(/wird gerade gesendet/);
      await expect(rechnungen.sendInvoiceMail(actor, rechnung.id, nachricht)).rejects.toThrow(/wird gerade gesendet/);
    };
    expect(await lauf()).toMatchObject({ sent: 1, errors: [] });
    expect(sent).toHaveLength(1);
  });

  it("ändert Termin und Inhalt desselben Eintrags", async () => {
    await planen();
    await rechnungen.planMail(actor, rechnung, { ...nachricht, subject: "Neuer Betreff" }, { date: "2026-05-13", hour: 14 }, jetzt);
    expect(await stand()).toMatchObject({ label: "13.05., 14 Uhr" });
    // Das Formular zeigt beim Ändern, was gewählt war, nicht noch einmal die Vorlage
    expect((await rechnungen.scheduleDraft(rechnung, jetzt))?.planned).toEqual({
      ...nachricht,
      subject: "Neuer Betreff",
      date: "2026-05-13",
      hour: 14,
      ansprechpartnerCopy: false,
      attachmentIds: [],
    });
    await lauf();
    expect(sent).toHaveLength(0);
    await lauf(berlinInstant("2026-05-13", 14)!);
    expect(sent.map((s) => s.subject)).toEqual(["Neuer Betreff"]);
  });

  it("sendet eine stornierte Rechnung nicht und vermerkt den Grund", async () => {
    await planen();
    await rechnungen.cancelInvoice(actor, rechnung.id, "2026-05-11");
    // Der Vermerk steht sofort da, nicht erst nach dem nächsten Lauf
    expect(await stand()).toMatchObject({ status: "dropped", note: expect.stringMatching(/storniert/) });
    expect(await lauf()).toEqual({ sent: 0, dropped: 1, errors: [] });
    expect(sent).toHaveLength(0);
    expect(await stand()).toMatchObject({ status: "dropped", note: expect.stringMatching(/storniert/) });
    await expect(planen()).rejects.toThrow(/storniert/);
  });

  it("sendet ein ersetztes, angenommenes oder abgelehntes Angebot nicht", async () => {
    const [ersetzt, angenommen, abgelehnt] = [await angebot(), await angebot(), await angebot()];
    for (const doc of [ersetzt, angenommen, abgelehnt]) await planen(doc);
    await rechnungen.finalizeQuote(actor, (await rechnungen.copyQuote(actor, ersetzt.id, "2026-05-11", true)).id);
    await rechnungen.setQuoteDecision(actor, angenommen.id, "angenommen");
    await rechnungen.setQuoteDecision(actor, abgelehnt.id, "abgelehnt");
    expect(await lauf()).toEqual({ sent: 0, dropped: 3, errors: [] });
    expect(sent).toHaveLength(0);
    expect((await stand(ersetzt))!.note).toMatch(/ersetzt/i);
    expect((await stand(angenommen))!.note).toMatch(/angenommen/);
    expect((await stand(abgelehnt))!.note).toMatch(/abgelehnt/);
  });

  it("entfällt mit dem Versand von Hand; scheitert der, bleibt der Termin", async () => {
    await planen();
    beimSenden = async () => {
      throw new Error("Postfach voll");
    };
    expect(await rechnungen.sendInvoiceMail(actor, rechnung.id, nachricht)).toMatchObject({ ok: false });
    expect(await stand()).toMatchObject({ status: "planned", label: "12.05., 8 Uhr" });

    beimSenden = async () => {
      // Kommt der Termin mitten im Versand von Hand, sendet der Lauf nicht auch noch
      expect(await lauf()).toEqual({ sent: 0, dropped: 0, errors: [] });
    };
    await rechnungen.sendInvoiceMail(actor, rechnung.id, nachricht);
    expect(await stand()).toMatchObject({ status: "dropped", note: expect.stringMatching(/^Schon vorher gesendet/) });
    await lauf();
    expect(sent).toHaveLength(1);

    const doc = await angebot();
    await planen(doc);
    beimSenden = async () => {};
    await rechnungen.sendQuoteMail(actor, doc.id, nachricht);
    await lauf();
    expect(sent).toHaveLength(2);
  });

  it("holt den Versand bis einen Tag nach dem Termin nach, danach meldet Haben ihn", async () => {
    const doc = await angebot();
    await planen(doc);
    await lauf(spaeter(24));
    expect(sent).toHaveLength(1);

    await planen();
    expect((await lauf(new Date(spaeter(24).getTime() + 1000))).errors).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(await stand()).toMatchObject({ status: "failed", note: expect.stringMatching(/nicht gelaufen/) });
    expect(await rechnungen.failedScheduledMails(jetzt)).toEqual([
      { ...rechnung, number: "2026-001", customer: "Nordwerk Software GmbH", label: "12.05., 8 Uhr", note: expect.stringMatching(/nicht gelaufen/) },
    ]);

    // Neu geplant ist die Meldung weg, und der neue Termin gilt
    await planen(rechnung, { date: "2026-05-15", hour: 9 });
    expect(await rechnungen.failedScheduledMails()).toEqual([]);
    await lauf(berlinInstant("2026-05-15", 9)!);
    expect(sent).toHaveLength(2);
  });

  it("meldet einen gescheiterten Versand, wiederholt ihn nicht von selbst und vergisst ihn nach dem Versand von Hand oder Verwerfen", async () => {
    const doc = await angebot();
    await planen();
    await planen(doc);
    beimSenden = async () => {
      throw new Error("Postfach voll");
    };
    expect((await lauf()).errors).toHaveLength(2);
    beimSenden = async () => {};
    await lauf(spaeter(1));
    expect(sent).toHaveLength(0);
    expect((await rechnungen.failedScheduledMails()).map((m) => m.note)).toEqual(["Postfach voll", "Postfach voll"]);

    await rechnungen.sendInvoiceMail(actor, rechnung.id, nachricht);
    await rechnungen.cancelScheduledMail(actor, doc);
    expect(await rechnungen.failedScheduledMails()).toEqual([]);
    expect(await stand(doc)).toBeNull();
  });

  it("sendet nach einem Absturz mitten im Versand nicht noch einmal, sondern meldet ihn als ungeklärt", async () => {
    await planen();
    await sql`update scheduled_mails set status = 'sending', updated_at = ${faellig.toISOString()}`;
    // Ein anderer Lauf könnte noch senden
    await lauf(new Date(faellig.getTime() + 60_000));
    expect(await stand()).toMatchObject({ status: "sending" });
    expect((await lauf(spaeter(1))).errors).toHaveLength(1);
    expect(sent).toHaveLength(0);
    expect(await stand()).toMatchObject({ status: "failed", note: expect.stringMatching(/unterbrochen/) });
  });

  it("schlägt den nächsten Werktag um 8 Uhr vor, nach dem Bundesland der Firma und auch nach einem gescheiterten Termin", async () => {
    // Fronleichnam (4. Juni 2026) ist in Bayern Feiertag, in Hamburg nicht
    const mittwoch = new Date("2026-06-03T10:00:00Z");
    expect(await rechnungen.scheduleDraft(rechnung, mittwoch))?.toEqual({ suggestion: { date: "2026-06-05", hour: 8 }, planned: null });
    await sql`update company set bundesland = 'HH'`;
    expect((await rechnungen.scheduleDraft(rechnung, mittwoch))?.suggestion).toEqual({ date: "2026-06-04", hour: 8 });

    await planen();
    await lauf(spaeter(25));
    expect((await rechnungen.scheduleDraft(rechnung, mittwoch))?.planned).toMatchObject({ date: "2026-06-04", hour: 8, subject: "Ihre Rechnung" });
  });

  it("bietet keinen Termin an, wenn das Dokument storniert oder das Angebot beantwortet ist", async () => {
    const offen = await angebot();
    expect(await rechnungen.scheduleDraft(offen, jetzt)).toMatchObject({ planned: null });
    await rechnungen.setQuoteDecision(actor, offen.id, "angenommen");
    expect(await rechnungen.scheduleDraft(offen, jetzt)).toBeNull();
    await rechnungen.cancelInvoice(actor, rechnung.id, "2026-05-12");
    expect(await rechnungen.scheduleDraft(rechnung, jetzt)).toBeNull();
  });

  it("nimmt nur festgeschriebene Dokumente, einen Termin in der Zukunft und eigene Anhänge an", async () => {
    await expect(planen(rechnung, { date: "2026-05-11", hour: 8 })).rejects.toThrow(/Zukunft/);
    await expect(rechnungen.planMail(actor, rechnung, { ...nachricht, attachmentIds: [crypto.randomUUID()] }, termin, jetzt)).rejects.toThrow(/Anhang/);
    const entwurf = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-05-01",
      validUntil: "2026-05-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines,
    });
    await expect(planen({ kind: "angebot", id: entwurf.id })).rejects.toThrow(/festgeschriebene/);
    await expect(planen({ kind: "rechnung", id: crypto.randomUUID() })).rejects.toThrow(/nicht gefunden/);
    await expect(rechnungen.cancelScheduledMail(actor, rechnung)).rejects.toThrow(/kein Versand geplant/);
    expect(await sql`select id from scheduled_mails`).toHaveLength(0);
  });

  it("schreibt Planen und Abbrechen dem Nutzer zu, den Versand dem Hintergrundlauf", async () => {
    await planen();
    await lauf();
    const zeilen = await sql<{ actor: string; status: string }[]>`
      select actor, new_value->>'status' as status from audit_log where table_name = 'scheduled_mails' and row_id = (select id::text from scheduled_mails) order by seq`;
    expect(zeilen.map((z) => [z.actor, z.status])).toEqual([
      [actor, "planned"],
      ["system:geplanter-versand", "sending"],
      ["system:geplanter-versand", "sent"],
    ]);
  });
});
