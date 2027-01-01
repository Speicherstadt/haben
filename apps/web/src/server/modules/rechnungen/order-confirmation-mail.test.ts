import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { actor, lines, nachricht, postfachVoll, versandUmgebung } from "./test-geplanter-versand.ts";

describe.skipIf(!testDatabaseUrl)("Auftragsbestätigung per E-Mail (Postgres, #4386)", () => {
  const { u, angebot } = versandUmgebung({ mailTransport: () => import("../mail/mail.ts"), umsatzStand: kleinunternehmerStand });

  const angenommen = async (overrides = {}) => {
    const { id } = await angebot(overrides);
    await u.rechnungen.setQuoteDecision(actor, id, "angenommen");
    // Fester Tag der Annahme, damit der Text nicht vom Tag des Testlaufs abhängt
    await u.sql`update quotes set decided_at = '2026-05-08T10:00:00Z' where id = ${id}`;
    const [quote] = await u.sql`select number from quotes where id = ${id}`;
    return { kind: "abrufbestaetigung" as const, id, number: quote!.number as string };
  };
  const festgeschrieben = async (input: Record<string, unknown> = { contactId: u.contactId, issueDate: "2026-05-11", lines }) => {
    const { confirmation } = await u.rechnungen.createOrderConfirmation(actor, u.rechnungen.orderConfirmationInputSchema.parse(input), "2026-05-11", {
      id: crypto.randomUUID(),
    });
    return { kind: "auftragsbestaetigung" as const, id: confirmation.id, number: confirmation.number };
  };
  type Quelle = Parameters<typeof u.rechnungen.bestaetigungMailDraft>[0];
  /** Wie das Formular: Beim Senden geht der Stand vom Öffnen mit */
  const senden = async (quelle: Quelle) => {
    const { stand } = await u.rechnungen.bestaetigungMailDraft(quelle);
    return u.rechnungen.sendBestaetigungMail(actor, quelle, { ...nachricht, stand });
  };
  /** nodemailer ersetzt den Inhalt beim jsonTransport durch Base64 */
  const gesendetesPdf = () => Buffer.from((u.sent[0]!.attachments![0] as unknown as { content: string }).content, "base64");
  const protokoll = () => u.sql`select kind, quote_id, order_confirmation_id, ok, error, attachments from mail_log`;
  const bericht = () =>
    u.sql`insert into mail_bounces (mail_log_id, recipient, reported_at) select id, 'einkauf@nordwerk.example', created_at from mail_log order by created_at desc limit 1`;

  it("sendet die festgeschriebene mit dem gespeicherten PDF und merkt den Versand an ihr", async () => {
    const [ab, andere] = [await festgeschrieben(), await festgeschrieben()];
    const entwurf = await u.rechnungen.bestaetigungMailDraft(ab, "Max Muster");
    expect(entwurf).toMatchObject({ to: "einkauf@nordwerk.example", configured: true, copyPossible: true });
    expect(entwurf.subject).toContain(ab.number);
    expect(entwurf.body).toContain("11.05.2026");
    expect(entwurf.body).not.toMatch(/[{}]/);

    expect(await senden(ab)).toMatchObject({ ok: true });
    const gespeichert = (await u.rechnungen.loadOrderConfirmationPdf(ab.id))!;
    // copyToMe: Blindkopie an die eigene Adresse
    expect(u.sent).toMatchObject([{ to: nachricht.to, bcc: "rechnung@testfirma.example", attachments: [{ filename: gespeichert.filename }] }]);
    expect(gesendetesPdf().equals(Buffer.from(gespeichert.pdf))).toBe(true);

    expect(await protokoll()).toMatchObject([
      { kind: "auftragsbestaetigung", quote_id: null, order_confirmation_id: ab.id, ok: true, attachments: [gespeichert.filename] },
    ]);
    expect(await u.rechnungen.mailsForConfirmation(ab.id)).toMatchObject([{ recipient: nachricht.to, ok: true }]);
    expect(await u.rechnungen.mailsForConfirmation(andere.id)).toEqual([]);
    expect(await u.rechnungen.confirmationsSentByMail([ab.id, andere.id])).toEqual(new Set([ab.id]));
    expect(await u.rechnungen.confirmationsSentByMail([])).toEqual(new Set());
  });

  it("sendet die auf Abruf und merkt den Versand am Angebot, ohne dass es als gesendet oder nachgefasst zählt", async () => {
    const auf = await angenommen();
    const entwurf = await u.rechnungen.bestaetigungMailDraft(auf);
    expect(entwurf.subject).toContain(auf.number);
    // Datum der Bestätigung ist der Tag der Annahme
    expect(entwurf.body).toContain("08.05.2026");
    await senden(auf);
    expect(u.sent[0]!.attachments).toMatchObject([{ filename: entwurf.attachments[0] }]);
    expect(gesendetesPdf().subarray(0, 5).toString()).toBe("%PDF-");
    expect(await protokoll()).toMatchObject([{ kind: "auftragsbestaetigung", quote_id: auf.id, order_confirmation_id: null, ok: true }]);
    expect(await u.rechnungen.mailsForQuote(auf.id)).toMatchObject([{ kind: "auftragsbestaetigung", ok: true, sentFolder: null, sentFolderError: null }]);
    expect(await u.rechnungen.quotesSentByMail()).toEqual(new Set());
  });

  it("nennt in der festgeschriebenen aus einem Angebot dessen Nummer und Datum über die eigene Vorlage", async () => {
    const auf = await angenommen();
    const { saveMailTemplates } = await import("../mail/index.ts");
    await saveMailTemplates(actor, {
      templates: { "auftragsbestaetigung:de": { subject: "Auftrag {nummer}", body: "Zu {angebotsnummer} vom {angebotsdatum}: {betrag}" } },
      namedTemplates: [
        { id: crypto.randomUUID(), name: "Wartung", kind: "auftragsbestaetigung", language: "de", subject: "", body: "Wartung {nummer}" },
        { id: crypto.randomUUID(), name: "Nur Angebot", kind: "angebot", language: "de", subject: "", body: "Angebot" },
      ],
    } as Parameters<typeof saveMailTemplates>[1]);
    const ab = await festgeschrieben({ quoteId: auf.id });
    const entwurf = await u.rechnungen.bestaetigungMailDraft(ab);
    expect(entwurf.subject).toBe(`Auftrag ${ab.number}`);
    expect(entwurf.body.replace(/\u00a0/g, " ")).toBe(`Zu ${auf.number} vom 01.05.2026: 1.190,00 €`);
    expect(entwurf.templates.map((t) => t.name)).toEqual(["Standard", "Wartung"]);
    expect(entwurf.templates[1]).toMatchObject({ subject: `Auftrag ${ab.number}`, body: `Wartung ${ab.number}` });
  });

  it("schreibt zuerst dem Ansprechpartner am Beleg, auf Abruf wie festgeschrieben", async () => {
    const person = { name: "Kim Beispiel", email: "kim@nordwerk.example" };
    const contactPersonId = await u.stammdaten.createContactPerson(actor, u.contactId, {
      ...person,
      rolle: "",
      telefon: "",
      anrede: "",
      abteilung: "",
    } as Parameters<typeof u.stammdaten.createContactPerson>[2]);
    const auf = await angenommen({ contactPersonId });
    const erwartet = { to: person.email, empfaengerQuelle: "vom Ansprechpartner am Beleg" };
    expect(await u.rechnungen.bestaetigungMailDraft(auf)).toMatchObject(erwartet);
    expect(await u.rechnungen.bestaetigungMailDraft(await festgeschrieben({ quoteId: auf.id }))).toMatchObject(erwartet);
  });

  it("sendet auf Abruf nicht mehr, sobald zum Angebot eine festgeschriebene da ist", async () => {
    const auf = await angenommen();
    const { stand } = await u.rechnungen.bestaetigungMailDraft(auf);
    const ab = await festgeschrieben({ quoteId: auf.id });
    await expect(u.rechnungen.sendBestaetigungMail(actor, auf, { ...nachricht, stand })).rejects.toThrow(`Auftragsbestätigung ${ab.number}`);
    await expect(u.rechnungen.bestaetigungMailDraft(auf)).rejects.toThrow(`Auftragsbestätigung ${ab.number}`);
    expect(await protokoll()).toEqual([]);
    expect(u.sent).toEqual([]);
  });

  it("sendet auf Abruf nur den Stand vom Öffnen, damit Text und PDF denselben Betrag nennen", async () => {
    const auf = await angenommen({ lines: [...lines, { ...lines[0]!, description: "Schulung", kind: "optional" }] });
    const { stand } = await u.rechnungen.bestaetigungMailDraft(auf);
    await u.rechnungen.setQuoteDecision(actor, auf.id, "angenommen", [2]);
    await u.sql`update quotes set decided_at = '2026-05-08T10:00:00Z' where id = ${auf.id}`;
    await expect(u.rechnungen.sendBestaetigungMail(actor, auf, { ...nachricht, stand })).rejects.toThrow("seit dem Öffnen geändert");
    expect(await protokoll()).toEqual([]);
    expect(await senden(auf)).toMatchObject({ ok: true });
  });

  it("lehnt offene, abgelehnte und ersetzte Angebote und unbekannte Bestätigungen ab", async () => {
    const offen = { kind: "abrufbestaetigung" as const, id: (await angebot()).id };
    await expect(u.rechnungen.sendBestaetigungMail(actor, offen, { ...nachricht, stand: "" })).rejects.toThrow("nicht als angenommen markiert");
    await u.rechnungen.setQuoteDecision(actor, offen.id, "abgelehnt");
    await expect(u.rechnungen.bestaetigungMailDraft(offen)).rejects.toThrow("nicht als angenommen markiert");
    const { id } = await angebot();
    const revision = await u.rechnungen.copyQuote(actor, id, "2026-05-12", true);
    await u.rechnungen.finalizeQuote(actor, revision.id);
    await expect(u.rechnungen.sendBestaetigungMail(actor, { kind: "abrufbestaetigung", id }, { ...nachricht, stand: "" })).rejects.toThrow("ist ersetzt durch");
    await expect(u.rechnungen.bestaetigungMailDraft({ kind: "auftragsbestaetigung", id: crypto.randomUUID() })).rejects.toThrow("nicht gefunden");
    expect(await protokoll()).toEqual([]);
    expect(u.sent).toEqual([]);
  });

  it("hält einen gescheiterten Versand fest; die Bestätigung gilt nicht als gesendet", async () => {
    const ab = await festgeschrieben();
    u.beimSenden = postfachVoll;
    expect(await senden(ab)).toMatchObject({ ok: false });
    expect(await u.rechnungen.mailsForConfirmation(ab.id)).toMatchObject([{ ok: false, error: expect.stringContaining("Postfach voll") }]);
    expect(await u.rechnungen.confirmationsSentByMail([ab.id])).toEqual(new Set());
  });

  it("weist auf Unzustellbares an der Bestätigung hin, bis erneut gesendet oder abgehakt ist", async () => {
    const ab = await festgeschrieben();
    const beleg = { kind: ab.kind, id: ab.id };
    await senden(ab);
    await bericht();
    expect(await u.rechnungen.undeliveredMails()).toMatchObject([{ ...ab, mail: "auftragsbestaetigung", recipients: ["einkauf@nordwerk.example"] }]);
    // Eine andere Bestätigung zu senden, erledigt den Hinweis nicht
    await senden(await festgeschrieben());
    expect(await u.rechnungen.undeliveredMailsOf(beleg)).toHaveLength(1);
    await senden(ab);
    expect(await u.rechnungen.undeliveredMailsOf(beleg)).toEqual([]);
    await bericht();
    const [hinweis] = await u.rechnungen.undeliveredMailsOf(beleg);
    await u.rechnungen.dismissUndelivered(actor, beleg, hinweis!.bounceIds);
    expect(await u.rechnungen.undeliveredMails()).toEqual([]);
  });

  it("weist am angenommenen Angebot auf die unzustellbare Bestätigung hin, nicht mehr auf das Angebot selbst", async () => {
    const { id } = await angebot();
    await u.rechnungen.sendQuoteMail(actor, id, { ...nachricht });
    await bericht();
    await u.rechnungen.setQuoteDecision(actor, id, "angenommen");
    expect(await u.rechnungen.undeliveredMailsOf({ kind: "angebot", id })).toEqual([]);
    await senden({ kind: "abrufbestaetigung", id });
    await bericht();
    expect(await u.rechnungen.undeliveredMailsOf({ kind: "angebot", id })).toMatchObject([{ kind: "auftragsbestaetigung" }]);
    expect(await u.rechnungen.undeliveredMails()).toMatchObject([{ kind: "angebot", id, mail: "auftragsbestaetigung" }]);
  });

  it("hakt für „vertrieb“ am Angebot nur ab, was nicht die Bestätigung betrifft", async () => {
    const { id } = await angebot();
    const beleg = { kind: "angebot" as const, id };
    await u.rechnungen.sendQuoteMail(actor, id, { ...nachricht });
    await bericht();
    await u.rechnungen.setQuoteDecision(actor, id, "angenommen");
    await senden({ kind: "abrufbestaetigung", id });
    await bericht();
    const bounceIds = (await u.sql`select id from mail_bounces`).map((bounce) => bounce.id as string);
    const offen = () => u.sql`select kind from mail_bounces join mail_log on mail_log.id = mail_log_id where dismissed_at is null`;
    await u.rechnungen.dismissUndelivered(actor, beleg, bounceIds, { ohneBestaetigungen: true });
    expect(await offen()).toEqual([{ kind: "auftragsbestaetigung" }]);
    await u.rechnungen.dismissUndelivered(actor, beleg, bounceIds);
    expect(await offen()).toEqual([]);
  });

  it("lässt den Hinweis am Angebot fallen, sobald die Zusage zurückgenommen oder die festgeschriebene gesendet ist", async () => {
    const zurueck = await angenommen();
    await senden(zurueck);
    await bericht();
    await u.rechnungen.setQuoteDecision(actor, zurueck.id, null);
    expect(await u.rechnungen.undeliveredMails()).toEqual([]);

    const auf = await angenommen();
    await senden(auf);
    await bericht();
    const ab = await festgeschrieben({ quoteId: auf.id });
    // Festgeschrieben ist noch nicht gesendet, auch nicht nach einem gescheiterten Versuch
    u.beimSenden = postfachVoll;
    await senden(ab);
    expect(await u.rechnungen.undeliveredMails()).toMatchObject([{ kind: "angebot", id: auf.id }]);
    u.beimSenden = async () => {};
    await senden(ab);
    expect(await u.rechnungen.undeliveredMails()).toEqual([]);
  });
});
