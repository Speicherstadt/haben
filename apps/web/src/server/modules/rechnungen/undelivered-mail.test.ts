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
  /** Ein Zustellbericht zur letzten Mail, `vorher` Sekunden vor jetzt im Postfach eingegangen */
  const bericht = async (recipient = kunde, vorher = 0) => {
    const [mail] = await u.sql`select id from mail_log order by created_at desc limit 1`;
    const [bounce] = await u.sql`insert into mail_bounces (mail_log_id, recipient, reported_at)
      values (${mail!.id}, ${recipient}, now() - make_interval(secs => ${vorher})) returning id`;
    return bounce!.id as string;
  };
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
    await senden(u.rechnung);
    const [first] = await u.sql`select id from mail_log`;
    await senden(u.rechnung, "buchhaltung@nordwerk.example");
    await u.sql`insert into mail_bounces (mail_log_id, recipient, reported_at) values (${first!.id}, ${kunde}, now() - interval '1 hour')`;
    expect(await offen(u.rechnung)).toEqual([]);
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
