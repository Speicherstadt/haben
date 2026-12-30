import nodemailer from "nodemailer";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { BounceScan } from "./bounce-scan.ts";
import type { OutgoingMail } from "./transport.ts";

/** Ein Postfach ohne neue Mails; hält fest, was Haben damit tut */
const mailbox = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    failing: false,
    connect: async () => void calls.push("connect"),
    getMailboxLock: async () => {
      calls.push("lesen");
      if (mailbox.failing) throw new Error("weg");
      return { release: () => {} };
    },
    mailbox: { uidValidity: 7n },
    search: async () => [],
    logout: async () => void calls.push("logout"),
    close: () => {},
  };
});
vi.mock(import("./imap-client.ts"), async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, imapClient: vi.fn(() => mailbox as never), withDeadline: vi.fn(original.withDeadline) as typeof original.withDeadline };
});

describe.skipIf(!testDatabaseUrl)("Unzustellbare Mails finden (Postgres, #4222)", () => {
  let mail: typeof import("./index.ts");
  let bounces: typeof import("./bounces.ts");
  let sql: postgres.Sql;
  const sent: OutgoingMail[] = [];
  /** Die fertigen Nachrichten, wie nodemailer sie übergäbe */
  const raw: string[] = [];
  const invoiceId = "00000000-0000-4000-8000-000000004222";
  const now = new Date("2026-12-28T10:00:00Z");
  const receivedAt = new Date("2026-12-28T09:12:03Z");

  const settings = {
    host: "smtp.testfirma.example",
    port: 465,
    secure: true,
    username: "max",
    password: "geheim",
    fromAddress: "rechnung@testfirma.example",
    reminderTo: "max@testfirma.example",
    remindersEnabled: false,
    reminderDays: [],
    bounceCheck: true,
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    mail = await import("./index.ts");
    bounces = await import("./bounces.ts");
    (await import("./transport.ts")).setMailTransportForTests(() => {
      const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
      return {
        sendMail: async (message) => {
          sent.push(message);
          raw.push(((await transport.sendMail(message)).message as Buffer).toString("utf8"));
        },
      };
    });
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    sent.length = 0;
    raw.length = 0;
    await leeren(sql)`truncate mail_bounces, mail_bounce_state, mail_log, mail_settings, invoices, contact_versions, contacts cascade`;
    await sql`insert into contacts (id, name) values (${invoiceId}, 'Nordwerk Software GmbH')`;
    await sql`insert into invoices (id, contact_id, issue_date, due_date) values (${invoiceId}, ${invoiceId}, '2026-12-28', '2027-01-11')`;
    await mail.saveMailSettings("max", settings);
  });

  const send = async (over: Partial<Parameters<typeof mail.send>[1]> = {}) => {
    await mail.send("max", { kind: "rechnung", to: "a@kunde.example", subject: "Ihre Rechnung", text: "Anbei", html: "<p>Anbei</p>", invoiceId, ...over });
    return sent.at(-1)!.messageId!;
  };
  const found = (messageId: string, failed: string[], over: Partial<BounceScan> = {}) =>
    vi.fn(async () => ({ uidValidity: 7, lastUid: 12, reports: [{ report: { messageId, failed }, receivedAt }], ...over }));
  const recorded = async () =>
    (
      await sql`select recipient, reported_at = ${receivedAt.toISOString()}::timestamptz as tag, dismissed_at is null as offen from mail_bounces order by recipient`
    ).map((row) => ({
      ...row,
    }));

  it("merkt sich die Message-ID, mit der die Mail hinausging", async () => {
    const messageId = await send();
    expect(messageId).toMatch(/^<[0-9a-f-]{36}@testfirma\.example>$/);
    expect(raw[0]).toContain(`Message-ID: ${messageId}`);
    expect(await sql`select message_id from mail_log`).toEqual([{ message_id: messageId }]);
    expect(await send()).not.toBe(messageId);
  });

  it("sieht ab Werk in kein Postfach", async () => {
    const { bounceCheck: _, ...factory } = settings;
    await mail.saveMailSettings("max", factory);
    const scan = found("<x@testfirma.example>", []);
    expect(await bounces.runDueBounceCheck(now, scan)).toBeNull();
    expect(scan).not.toHaveBeenCalled();
    expect((await mail.mailSettingsSummary())!.bounceCheck).toBe(false);
  });

  it("nennt bei mehreren Empfängern nur die betroffenen, geschrieben wie im Protokoll", async () => {
    const messageId = await send({ to: "a@kunde.example, Einkauf@Kunde.example", cc: "c@kunde.example", bcc: "max@testfirma.example" });
    expect(await bounces.runDueBounceCheck(now, found(messageId, ["einkauf@kunde.example", "c@kunde.example", "fremd@anderswo.example"]))).toEqual({
      found: 2,
    });
    expect(await recorded()).toEqual([
      { recipient: "c@kunde.example", tag: true, offen: true },
      { recipient: "Einkauf@Kunde.example", tag: true, offen: true },
    ]);
  });

  it.each(["rechnung", "mahnung", "ratenzahlung", "angebot", "nachfassen"] as const)("ordnet den Bericht zu einer Mail der Art „%s“ zu", async (kind) => {
    const messageId = await send({ kind });
    expect(await bounces.runDueBounceCheck(now, found(messageId, ["a@kunde.example"]))).toEqual({ found: 1 });
  });

  it("ändert nichts am Protokoll des Versands", async () => {
    const messageId = await send();
    const before = await sql`select * from mail_log`;
    await bounces.runDueBounceCheck(now, found(messageId, ["a@kunde.example"]));
    expect(await sql`select * from mail_log`).toEqual(before);
  });

  it("speichert nichts zu einer fremden Mail, zu fremden Empfängern oder zu einer Mail ohne Beleg", async () => {
    const messageId = await send();
    const test = await send({ kind: "test", invoiceId: undefined, to: "max@testfirma.example" });
    await bounces.runDueBounceCheck(now, found("<fremd@anderswo.example>", ["a@kunde.example"]));
    await bounces.runDueBounceCheck(now, found(messageId, ["fremd@anderswo.example"]));
    await bounces.runDueBounceCheck(now, found(test, ["max@testfirma.example"]));
    expect(await recorded()).toEqual([]);
  });

  it("nimmt denselben Bericht kein zweites Mal auf, auch nicht nach dem Abhaken", async () => {
    const messageId = await send();
    const scan = found(messageId, ["a@kunde.example"]);
    await bounces.runDueBounceCheck(now, scan);
    await sql`update mail_bounces set dismissed_at = now()`;
    expect(await bounces.runDueBounceCheck(now, scan)).toEqual({ found: 0 });
    expect(await recorded()).toEqual([{ recipient: "a@kunde.example", tag: true, offen: false }]);
  });

  it("fährt dort fort, wo der letzte Lauf aufhörte, höchstens 30 Tage zurück", async () => {
    const scan = found("<x@testfirma.example>", []);
    await bounces.runDueBounceCheck(now, scan);
    await bounces.runDueBounceCheck(now, scan);
    const since = new Date("2026-11-28T10:00:00Z");
    expect(scan.mock.calls.map((call) => (call as unknown[]).slice(1))).toEqual([
      [null, since],
      [{ uidValidity: 7, lastUid: 12 }, since],
    ]);
  });

  it("beginnt nach einem Wechsel des Postfachs von vorn", async () => {
    const scan = found("<x@testfirma.example>", []);
    await bounces.runDueBounceCheck(now, scan);
    await mail.saveMailSettings("max", { ...settings, imapHost: "imap.neu.example" });
    expect(await mail.bounceCheckStatus()).toBeNull();
    // Auch wenn der erste Lauf im neuen Postfach scheitert, gilt der alte Stand dort nicht
    await expect(bounces.runDueBounceCheck(now, vi.fn().mockRejectedValue(new Error("weg")))).rejects.toThrow();
    await bounces.runDueBounceCheck(now, scan);
    expect((scan.mock.lastCall as unknown[])[1]).toBeNull();
  });

  it("hält einen Fehler ohne die Antwort des Servers fest und fährt danach fort", async () => {
    await bounces.runDueBounceCheck(now, found("<x@testfirma.example>", []));
    const refused = Object.assign(new Error("NO a@kunde.example geheim"), { authenticationFailed: true, serverResponseCode: "AUTHENTICATIONFAILED" });
    const failing = bounces.runDueBounceCheck(now, vi.fn().mockRejectedValue(refused));
    await expect(failing).rejects.toThrow(/^Der Posteingang ließ sich nicht nach Zustellberichten durchsehen: Anmeldung abgelehnt, AUTHENTICATIONFAILED$/);
    expect(await mail.bounceCheckStatus()).toEqual({ checkedAt: now, lastError: "Anmeldung abgelehnt, AUTHENTICATIONFAILED" });
    const scan = found("<x@testfirma.example>", []);
    await bounces.runDueBounceCheck(now, scan);
    expect((scan.mock.lastCall as unknown[])[1]).toEqual({ uidValidity: 7, lastUid: 12 });
    expect(await mail.bounceCheckStatus()).toEqual({ checkedAt: now, lastError: null });
  });

  it("verbindet sich nicht mit einer gesperrten Adresse und nennt sie in den Einstellungen", async () => {
    await mail.saveMailSettings("max", { ...settings, imapHost: "169.254.169.254" });
    const { imapClient } = await import("./imap-client.ts");
    const original = await vi.importActual<typeof import("./imap-client.ts")>("./imap-client.ts");
    vi.mocked(imapClient).mockImplementationOnce(original.imapClient);
    mailbox.calls.length = 0;
    await expect(bounces.runDueBounceCheck(now)).rejects.toThrow("Gesperrte Adresse");
    expect(mailbox.calls).toEqual([]);
    expect((await mail.bounceCheckStatus())!.lastError).toMatch(/^Gesperrte Adresse: 169\.254\.169\.254 ist Link-Local/);
  });

  it.each([
    ["meldet sich nach dem Lesen ab", false],
    ["meldet sich auch nach einem Fehler ab", true],
  ])("%s, höchstens zehn Minuten nach dem Verbinden", async (_, failing) => {
    Object.assign(mailbox, { failing });
    mailbox.calls.length = 0;
    const run = bounces.runDueBounceCheck(now);
    await (failing ? expect(run).rejects.toThrow() : expect(run).resolves.toEqual({ found: 0 }));
    expect(mailbox.calls).toEqual(["connect", "lesen", "logout"]);
    const { withDeadline } = await import("./imap-client.ts");
    expect(withDeadline).toHaveBeenLastCalledWith(mailbox, 10 * 60 * 1000, expect.any(Function));
  });

  it("schreibt Hinweise ins Audit-Log, den stündlichen Stand nicht", async () => {
    const messageId = await send();
    const [{ last }] = (await sql`select coalesce(max(seq), 0)::int as last from audit_log`) as unknown as [{ last: number }];
    await bounces.runDueBounceCheck(now, found(messageId, ["a@kunde.example"]));
    await bounces.runDueBounceCheck(now, found(messageId, ["a@kunde.example"]));
    expect(await sql`select table_name, actor from audit_log where seq > ${last}`).toEqual([{ table_name: "mail_bounces", actor: "system:zustellberichte" }]);
    await expect(sql`truncate mail_bounces`).rejects.toThrow();
  });
});
