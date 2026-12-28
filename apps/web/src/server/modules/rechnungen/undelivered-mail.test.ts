import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { actor, nachricht, versandUmgebung } from "./test-geplanter-versand.ts";
import type { MailDocument } from "./scheduled-mail.ts";

describe.skipIf(!testDatabaseUrl)("Unzustellbare Mails am Beleg (Postgres, #4222)", () => {
  const { u, angebot } = versandUmgebung({ mailTransport: () => import("../mail/mail.ts"), umsatzStand: kleinunternehmerStand });
  const kunde = "einkauf@nordwerk.example";

  const senden = (doc: MailDocument, to = kunde) =>
    doc.kind === "rechnung"
      ? u.rechnungen.sendInvoiceMail(actor, doc.id, { ...nachricht, to })
      : u.rechnungen.sendQuoteMail(actor, doc.id, { ...nachricht, to });
  /** Ein Zustellbericht zur letzten Mail, so viele Sekunden nach ihrem Eintrag im Protokoll im Postfach eingegangen */
  const bericht = async (recipient = kunde, spaeter = 0) => {
    const [bounce] = await u.sql`insert into mail_bounces (mail_log_id, recipient, reported_at)
      select id, ${recipient}, created_at + make_interval(secs => ${spaeter}) from mail_log order by created_at desc limit 1 returning id`;
    return bounce!.id as string;
  };
  /** Eine Mail, die Haben vor so vielen Sekunden gesendet hat */
  const gesendet = (kind: string, vor: number, beleg: { invoice?: string; quote?: string; dunning?: string }) =>
    u.sql`insert into mail_log (kind, recipient, subject, ok, invoice_id, quote_id, dunning_id, created_at)
      values (${kind}, ${kunde}, 'Ihr Beleg', true, ${beleg.invoice ?? null}, ${beleg.quote ?? null}, ${beleg.dunning ?? null}, now() - make_interval(secs => ${vor}))`;
  const zuErledigen = async () => (await u.rechnungen.undeliveredMails()).length;
  const offen = async (doc: MailDocument) => (await u.rechnungen.undeliveredMailsOf(doc)).map(({ kind, recipients }) => ({ kind, recipients }));

  it("steht am Beleg und unter „Zu erledigen“, bis erneut gesendet wird; der Versandstatus bleibt", async () => {
    await senden(u.rechnung, `${kunde}, chef@nordwerk.example`);
    expect(await offen(u.rechnung)).toEqual([]);
    await bericht();
    expect(await offen(u.rechnung)).toEqual([{ kind: "rechnung", recipients: [kunde] }]);
    const [invoice] = await u.sql`select number from invoices where id = ${u.rechnung.id}`;
    expect(await u.rechnungen.undeliveredMails()).toEqual([
      { ...u.rechnung, mail: "rechnung", number: invoice!.number, recipients: [kunde], reportedAt: expect.any(Date) },
    ]);
    expect(await u.rechnungen.invoicesSentByMail()).toEqual(new Set([u.rechnung.id]));

    await senden(u.rechnung, "buchhaltung@nordwerk.example");
    expect(await offen(u.rechnung)).toEqual([]);
    expect(await u.rechnungen.undeliveredMails()).toEqual([]);
  });

  it("bleibt stehen, wenn der erneute Versand scheitert", async () => {
    await senden(u.rechnung);
    await bericht();
    u.beimSenden = async () => {
      throw new Error("Postfach voll");
    };
    await senden(u.rechnung).catch(() => {});
    expect(await offen(u.rechnung)).toHaveLength(1);
  });

  it("ist auch erledigt, wenn man nach dem Bericht schon erneut gesendet hat und Haben ihn erst danach liest", async () => {
    await gesendet("rechnung", 100, { invoice: u.rechnung.id });
    const [first] = await u.sql`select id from mail_log`;
    await gesendet("rechnung", 0, { invoice: u.rechnung.id });
    await u.sql`insert into mail_bounces (mail_log_id, recipient, reported_at) values (${first!.id}, ${kunde}, now() - interval '50 seconds')`;
    expect(await offen(u.rechnung)).toEqual([]);
  });

  it.each([
    ["kurz vor dem Protokolleintrag der Mail, etwa während Haben sie noch ablegt", -2],
    ["mit der Uhr eines Mailservers, die eine Stunde vorgeht", 3600],
  ])("erscheint auch bei einem Bericht %s und ist mit dem erneuten Versand erledigt", async (_, spaeter) => {
    await gesendet("rechnung", 100, { invoice: u.rechnung.id });
    await bericht(kunde, spaeter);
    expect(await offen(u.rechnung)).toHaveLength(1);
    expect(await zuErledigen()).toBe(1);
    await senden(u.rechnung);
    expect(await offen(u.rechnung)).toEqual([]);
  });

  it("bleibt stehen, wenn eine Mail zu einem anderen Beleg hinausgeht", async () => {
    const [invoice] = await u.sql`insert into invoices (contact_id, issue_date, due_date) values (${u.contactId}, '2026-05-11', '2026-05-25') returning id`;
    const [quote, other] = [await angebot(), await angebot()];
    await gesendet("rechnung", 100, { invoice: u.rechnung.id });
    await bericht();
    await gesendet("angebot", 90, { quote: quote.id });
    await bericht();
    await gesendet("rechnung", 0, { invoice: invoice!.id });
    await gesendet("angebot", 0, { quote: other.id });
    expect(await zuErledigen()).toBe(2);
  });

  it("gilt je Mahnung: Die zweite erledigt den Hinweis zur ersten nicht, die erste noch einmal schon", async () => {
    const mahnung = async (level: number) => {
      const [row] = await u.sql`insert into dunnings (invoice_id, level, date, due_date, open, total, intro, closing, pdf_sha256)
        values (${u.rechnung.id}, ${level}, '2026-06-01', '2026-06-15', 1000, 1000, 'Bitte zahlen', 'Danke', ${"a".repeat(64)}) returning id`;
      return row!.id as string;
    };
    const [first, second] = [await mahnung(1), await mahnung(2)];
    await gesendet("mahnung", 100, { invoice: u.rechnung.id, dunning: first });
    await bericht();
    await gesendet("mahnung", 50, { invoice: u.rechnung.id, dunning: second });
    expect(await zuErledigen()).toBe(1);
    await gesendet("mahnung", 0, { invoice: u.rechnung.id, dunning: first });
    expect(await zuErledigen()).toBe(0);
  });

  it("bleibt offen, wenn die weitere Mail vor dem Bericht hinausging", async () => {
    await senden(u.rechnung);
    const [first] = await u.sql`select id from mail_log`;
    await senden(u.rechnung, "buchhaltung@nordwerk.example");
    await u.sql`insert into mail_bounces (mail_log_id, recipient, reported_at) values (${first!.id}, ${kunde}, now() + interval '1 hour')`;
    expect(await offen(u.rechnung)).toHaveLength(1);
  });

  it("gilt je Art der Mail: Die Rechnung noch einmal zu senden, erledigt nicht die Mahnung", async () => {
    await u.sql`insert into mail_log (kind, recipient, subject, ok, invoice_id) values ('mahnung', ${kunde}, 'Mahnung', true, ${u.rechnung.id})`;
    await bericht();
    await senden(u.rechnung);
    expect(await offen(u.rechnung)).toEqual([{ kind: "mahnung", recipients: [kunde] }]);
    expect(await u.rechnungen.undeliveredMails()).toMatchObject([{ ...u.rechnung, mail: "mahnung" }]);
  });

  it("steht am Angebot, bis man es erneut sendet oder nachfasst", async () => {
    const quote = await angebot();
    await senden(quote);
    await bericht();
    expect(await offen(quote)).toEqual([{ kind: "angebot", recipients: [kunde] }]);
    expect(await offen(u.rechnung)).toEqual([]);
    expect(await u.rechnungen.undeliveredMails()).toMatchObject([{ ...quote, mail: "angebot" }]);
    await u.sql`insert into mail_log (kind, recipient, subject, ok, quote_id) values ('nachfassen', ${kunde}, 'Nachfassen', true, ${quote.id})`;
    expect(await offen(quote)).toEqual([]);
  });

  it("ist am Angebot erledigt, sobald eine Revision es ersetzt", async () => {
    const quote = await angebot();
    await senden(quote);
    await bericht();
    const revision = await u.rechnungen.copyQuote(actor, quote.id, "2026-05-12", true);
    expect(await offen(quote)).toHaveLength(1);
    await u.rechnungen.finalizeQuote(actor, revision.id);
    expect(await offen(quote)).toEqual([]);
    expect(await u.rechnungen.undeliveredMails()).toEqual([]);
  });

  it.each(["angenommen", "abgelehnt"] as const)("ist am Angebot erledigt, sobald es %s ist", async (decision) => {
    const [quote, other] = [await angebot(), await angebot()];
    await senden(quote);
    await bericht();
    await u.rechnungen.setQuoteDecision(actor, other.id, decision);
    expect(await offen(quote)).toHaveLength(1);
    await u.rechnungen.setQuoteDecision(actor, quote.id, decision);
    expect(await offen(quote)).toEqual([]);
    expect(await zuErledigen()).toBe(0);
    await u.rechnungen.setQuoteDecision(actor, quote.id, null);
    expect(await offen(quote)).toHaveLength(1);
  });

  it("ist an der Rechnung samt Mahnung und Ratenzahlung mit dem Storno erledigt, nicht mit einer Korrektur: Zu der braucht der Kunde auch das Original", async () => {
    await senden(u.rechnung);
    await bericht();
    const { id } = await u.rechnungen.createCorrection(actor, u.rechnung.id, "2026-05-12");
    const { draftInputOf } = await import("./external-reference.ts");
    const { invoice, lines } = (await u.rechnungen.getInvoice(id))!;
    const input = draftInputOf(invoice, lines);
    await u.rechnungen.updateDraft(actor, id, { ...input, lines: [{ ...input.lines[0]!, unitPrice: -20_000 }] });
    await u.rechnungen.finalizeInvoice(actor, id, kleinunternehmerStand);
    expect(await offen(u.rechnung)).toHaveLength(1);
    for (const kind of ["mahnung", "ratenzahlung"]) {
      await gesendet(kind, 0, { invoice: u.rechnung.id });
      await bericht();
    }
    const quote = await angebot();
    await gesendet("angebot", 0, { quote: quote.id });
    await bericht();
    expect(await zuErledigen()).toBe(4);
    await u.rechnungen.cancelInvoice(actor, u.rechnung.id, "2026-05-13");
    expect(await offen(u.rechnung)).toEqual([]);
    expect(await u.rechnungen.undeliveredMails()).toMatchObject([{ ...quote, mail: "angebot" }]);
  });

  it("lässt sich abhaken, aber nur am eigenen Beleg und nur, was die Seite zeigte", async () => {
    const quote = await angebot();
    await senden(u.rechnung, `${kunde}, chef@nordwerk.example`);
    const first = await bericht();
    await u.rechnungen.dismissUndelivered(actor, quote, [first]);
    await u.rechnungen.dismissUndelivered(actor, { kind: "angebot", id: u.rechnung.id }, [first]);
    expect(await offen(u.rechnung)).toEqual([{ kind: "rechnung", recipients: [kunde] }]);
    await bericht("chef@nordwerk.example");
    await u.rechnungen.dismissUndelivered(actor, u.rechnung, [first]);
    expect(await offen(u.rechnung)).toEqual([{ kind: "rechnung", recipients: ["chef@nordwerk.example"] }]);
    expect(await u.sql`select actor from audit_log where table_name = 'mail_bounces' and action = 'UPDATE'`).toEqual([{ actor }]);
  });
});
