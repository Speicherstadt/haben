import nodemailer from "nodemailer";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

type Mail = Parameters<ReturnType<typeof nodemailer.createTransport>["sendMail"]>[0];

describe.skipIf(!testDatabaseUrl)("Übersprungene Anhänge aus dem Postfach (#4424)", () => {
  let inbox: typeof import("./inbox.ts");
  let protokoll: typeof import("./inbox-protokoll.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  /** Ungelesene Mails im Speicher: UID → Quelltext */
  const box = new Map<number, Buffer>();
  /** UIDs, die laut Struktur keinen Beleg enthalten */
  const withoutReceipt = new Set<number>();
  let uid = 0;

  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true });
  const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
  const broken = { filename: "Rechnung-4711.pdf", content: Buffer.from("kein PDF") };
  const deliver = async (mail: Mail) => {
    const { message } = await composer.sendMail({ from: "Funknetz <rechnung@funknetz.example>", to: "belege@mustermann.example", text: "Anbei", ...mail });
    box.set(++uid, message as Buffer);
    return uid;
  };
  const open = async () => (await protokoll.openSkippedMails()).mails;

  beforeAll(async () => {
    sql = await setupTestDb();
    inbox = await import("./inbox.ts");
    protokoll = await import("./inbox-protokoll.ts");
    inbox.setInboxConnectorForTests(async () => ({
      unseen: async () => [...box.keys()],
      envelopes: async function* (uids) {
        for (const id of uids) yield { uid: id, sender: "rechnung@funknetz.example", receiptAttachment: !withoutReceipt.has(id) };
      },
      source: async (id) => ({ bytes: box.get(id)!, tooLarge: false }),
      markSeen: async (id) => void box.delete(id),
      move: async (id) => void box.delete(id),
      remove: async (id) => void box.delete(id),
      close: async () => {},
    }));
  }, 30_000);

  afterAll(async () => {
    inbox.setInboxConnectorForTests(null);
    await sql?.end();
  });

  beforeEach(async () => {
    box.clear();
    withoutReceipt.clear();
    await leeren(sql)`truncate inbox_dismissals, inbox_messages, inbox_outgoing, inbox_settings, document_amounts, documents cascade`;
    await inbox.saveInboxSettings(actor, { host: "imap.example.com", port: 993, secure: true, username: "belege@mustermann.example", password: "geheim" });
  });

  it("zeigt eine Mail mit beschädigtem PDF auch nach zehn weiteren, mit Absender, Betreff, Datei und Grund", async () => {
    await deliver({ subject: "Ihre Rechnung 4711", attachments: [broken] });
    await inbox.fetchInbox(actor);
    for (const n of Array.from({ length: 10 }, (_, i) => i))
      await deliver({ subject: `Rechnung ${n}`, attachments: [{ filename: `r${n}.pdf`, content: pdf(`${n}`) }] });
    expect(await inbox.fetchInbox(actor)).toMatchObject({ documents: 10, skipped: 0 });

    expect(await protokoll.openSkippedMails()).toMatchObject({
      total: 1,
      mails: [
        {
          sender: "Funknetz <rechnung@funknetz.example>",
          subject: "Ihre Rechnung 4711",
          skipped: [expect.stringMatching(/^Rechnung-4711\.pdf: Die Datei ist beschädigt oder kein echtes PDF oder Bild\. Erlaubt sind PDF/)],
        },
      ],
    });
    // Der PDF-Leser startet nach jedem unlesbaren PDF neu, hier zweimal je Mail: in der CI zusammen etwa eine halbe Sekunde
  }, 30_000);

  it("zeigt eine Mail auch, wenn ein anderer Anhang Beleg wurde, und ohne Übersprungenes nichts", async () => {
    await deliver({ subject: "Gut", attachments: [{ filename: "gut.pdf", content: pdf("gut") }] });
    await inbox.fetchInbox(actor);
    expect(await protokoll.openSkippedMails()).toEqual({ mails: [], total: 0 });

    await deliver({ subject: "Halb", attachments: [{ filename: "auch-gut.pdf", content: pdf("auch gut") }, broken] });
    await inbox.fetchInbox(actor);
    expect((await open()).map((mail) => mail.subject)).toEqual(["Halb"]);
  });

  it("hakt je Mail einmal ab, mit Nutzer im Änderungsprotokoll; die Mail bleibt im Abrufprotokoll", async () => {
    await deliver({ subject: "Eins", attachments: [broken] });
    await deliver({ subject: "Zwei", attachments: [broken] });
    await inbox.fetchInbox(actor);
    const eins = (await open()).find((mail) => mail.subject === "Eins")!;
    const [{ last }] = (await sql`select coalesce(max(seq), 0)::int as last from audit_log`) as unknown as [{ last: number }];

    await protokoll.dismissSkippedMails(actor, [eins.id]);
    await protokoll.dismissSkippedMails("zweiter-reiter", [eins.id]);

    expect((await open()).map((mail) => mail.subject)).toEqual(["Zwei"]);
    expect(await sql`select actor, action, table_name, new_value ->> 'inbox_message_id' as mail from audit_log where seq > ${last}`).toEqual([
      { actor, action: "INSERT", table_name: "inbox_dismissals", mail: eins.id },
    ]);
    expect((await protokoll.inboxLog({ skipped: true, limit: 10 })).total).toBe(2);
    await expect(sql`delete from inbox_dismissals`).rejects.toThrow();
    await expect(sql`truncate inbox_dismissals`).rejects.toThrow();
  });

  it("hakt nur Mails mit offenem Hinweis ab", async () => {
    await deliver({ subject: "Gut", attachments: [{ filename: "gut.pdf", content: pdf("gut") }] });
    await inbox.fetchInbox(actor);
    const { mails } = await protokoll.inboxLog({ limit: 10 });
    await protokoll.dismissSkippedMails(actor, [mails[0]!.id, "00000000-0000-4000-8000-000000000000"]);
    expect(await sql`select 1 from inbox_dismissals`).toHaveLength(0);
  });

  it("zeigt von einer gescheiterten Mail nur den letzten Versuch und nichts mehr, sobald einer gelingt", async () => {
    const mail = { subject: "Kaputt", messageId: "<kaputt@funknetz.example>", attachments: [{ filename: "kaputt.pdf", content: pdf("kaputt") }] };
    const failing = async () => {
      await sql`alter table documents add constraint test_kaputt check (filename <> 'kaputt.pdf')`;
      try {
        await deliver(mail);
        await inbox.fetchInbox(actor);
      } finally {
        await sql`alter table documents drop constraint test_kaputt`;
      }
    };
    await failing();
    const [first] = await open();
    expect(first!.skipped[0]).toMatch(/^Verarbeitung fehlgeschlagen: /);
    await protokoll.dismissSkippedMails(actor, [first!.id]);
    expect(await open()).toEqual([]);

    // Ein neuer Fehlschlag ist ein neuer Hinweis, der alte zählt daneben nicht
    await failing();
    await failing();
    expect(await open()).toHaveLength(1);
    expect((await protokoll.inboxLog({ limit: 10 })).total).toBe(3);

    await deliver(mail);
    await inbox.fetchInbox(actor);
    expect(await open()).toEqual([]);
  });

  it("meldet Signatur und Termin neben einer Rechnung nicht, eine Word-Datei schon", async () => {
    const rechnung = { filename: "r.pdf", content: pdf("signiert") };
    await deliver({
      subject: "Signiert",
      attachments: [
        rechnung,
        { filename: "smime.p7s", content: Buffer.from("sig"), contentType: "application/pkcs7-signature" },
        { filename: "termin.ics", content: Buffer.from("BEGIN:VCALENDAR"), contentType: "text/calendar" },
      ],
    });
    // Ein PDF mit falschem Typ bleibt ein Beleg
    await deliver({ subject: "Falscher Typ", attachments: [{ filename: "p.pdf", content: pdf("typ"), contentType: "application/pkcs7-signature" }] });
    // Lässt sich gar nichts davon ablegen, steht das wie bisher als „keine Anhänge“ im Protokoll, ohne Hinweis
    await deliver({ subject: "Nur Signatur", attachments: [{ filename: "smime.p7s", content: Buffer.from("s"), contentType: "application/pkcs7-signature" }] });
    expect(await inbox.fetchInbox(actor)).toMatchObject({ documents: 2 });
    expect(await open()).toEqual([]);
    expect(await sql`select skipped from inbox_messages where subject = 'Nur Signatur'`).toEqual([{ skipped: ["keine Anhänge"] }]);
    expect(await protokoll.inboxLog({ skipped: true, limit: 10 })).toMatchObject({ mails: [], total: 0 });

    await deliver({ subject: "Word", attachments: [{ filename: "Rechnung.docx", content: Buffer.from("PK") }, rechnung] });
    await inbox.fetchInbox(actor);
    expect((await open()).map((mail) => mail.skipped)).toEqual([[expect.stringMatching(/^Rechnung\.docx: /)]]);
  });

  it("blättert im Protokoll ohne Lücke und ohne Doppelte, auch bei gleichem Zeitpunkt", async () => {
    await sql`insert into inbox_messages (message_id, sender, subject, skipped, created_at)
      select '<' || n || '@x.example>', 'a@x.example', 'Mail ' || n, case when n % 3 = 0 then array['x.pdf: kaputt'] else '{}' end,
        '2026-12-29 08:00:00.123456+00'::timestamptz + (n / 4) * interval '1 microsecond' from generate_series(1, 25) n`;
    const pages = async (skipped: boolean) => {
      const subjects: string[] = [];
      let before: string | undefined;
      for (;;) {
        const page = await protokoll.inboxLog({ skipped, before, limit: 4 });
        subjects.push(...page.mails.map((mail) => mail.subject));
        before = page.mails.at(-1)?.id;
        if (!page.hasMore) return { subjects, total: page.total };
      }
    };
    const all = await pages(false);
    expect([all.subjects.length, new Set(all.subjects).size, all.total]).toEqual([25, 25, 25]);
    const skipped = await pages(true);
    expect(skipped.subjects.toSorted()).toEqual([3, 6, 9, 12, 15, 18, 21, 24].map((n) => `Mail ${n}`).toSorted());
    expect(skipped.total).toBe(8);
  });

  it("zeigt die neuesten Hinweise zuerst und lässt über der Grenze die ältesten weg", async () => {
    await sql`insert into inbox_messages (message_id, sender, subject, skipped, created_at)
      select '<' || n || '@x.example>', 'a@x.example', 'Mail ' || n, array['x.pdf: kaputt'], '2026-12-01 08:00:00+00'::timestamptz + n * interval '1 minute'
      from generate_series(1, 502) n`;
    const subjects = (await open()).map((mail) => mail.subject);
    expect([subjects[0], subjects[1], subjects.at(-1)]).toEqual(["Mail 502", "Mail 501", "Mail 3"]);
  });

  it("nimmt den Hinweis auch bei einer überlangen Message-ID weg, sobald das Nachholen gelingt", async () => {
    // Der Schlüssel des zweiten Versuchs behält nur die ersten 970 Zeichen
    const messageId = `<${"a".repeat(965)}@funknetz.example>`;
    await sql`insert into inbox_messages (message_id, sender, subject, received_at, skipped, created_at)
      values (${messageId}, 'rechnung@funknetz.example', 'Lang', '2026-12-29 08:00:00+00', array['Verarbeitung fehlgeschlagen: Speicher voll'], now() - interval '1 hour')`;
    expect(await open()).toHaveLength(1);
    await deliver({ subject: "Lang", messageId, date: new Date("2026-12-29T08:00:00Z"), attachments: [{ filename: "lang.pdf", content: pdf("lang") }] });
    expect(await inbox.fetchInbox(actor)).toMatchObject({ documents: 1 });
    expect(await sql`select length(message_id) as zeichen from inbox_messages order by created_at`).toEqual([{ zeichen: 984 }, { zeichen: 983 }]);
    expect(await open()).toEqual([]);
  });

  it("zeigt mit dem Filter keine gescheiterte Mail, die Haben inzwischen nachgeholt hat", async () => {
    const mail = { subject: "Nachgeholt", messageId: "<nachgeholt@funknetz.example>", attachments: [{ filename: "kaputt.pdf", content: pdf("nachgeholt") }] };
    await sql`alter table documents add constraint test_kaputt check (filename <> 'kaputt.pdf')`;
    try {
      await deliver(mail);
      await inbox.fetchInbox(actor);
    } finally {
      await sql`alter table documents drop constraint test_kaputt`;
    }
    expect((await protokoll.inboxLog({ skipped: true, limit: 10 })).total).toBe(1);
    await deliver(mail);
    expect(await inbox.fetchInbox(actor)).toMatchObject({ documents: 1 });
    expect((await protokoll.inboxLog({ limit: 10 })).total).toBe(2);
    expect(await protokoll.inboxLog({ skipped: true, limit: 10 })).toMatchObject({ mails: [], total: 0 });
  });

  it("zählt über der Grenze der Belegseite weiter", async () => {
    await sql`insert into inbox_messages (message_id, sender, subject, skipped)
      select '<' || n || '@x.example>', 'a@x.example', '', array['x.pdf: kaputt'] from generate_series(1, 501) n`;
    const { mails, total } = await protokoll.openSkippedMails();
    expect([mails.length, total]).toEqual([500, 501]);
  });

  it("lässt den Hinweis auf eine gescheiterte Rechnung stehen, wenn unter ihrer Message-ID eine andere Mail kommt", async () => {
    const messageId = "<rechnung-4711@funknetz.example>";
    await sql`insert into inbox_messages (message_id, sender, subject, skipped, created_at)
      values (${messageId}, 'rechnung@funknetz.example', 'Ihre Rechnung 4711', array['Verarbeitung fehlgeschlagen: Speicher voll'], now() - interval '1 hour')`;
    await deliver({ from: "fremd@example.com", subject: "Hallo", messageId, attachments: [{ filename: "werbung.pdf", content: pdf("werbung") }] });
    expect(await inbox.fetchInbox(actor)).toMatchObject({ documents: 1 });
    expect((await open()).map((mail) => mail.subject)).toEqual(["Ihre Rechnung 4711"]);
  });

  it.each([
    ["Absender", { from: "fremd@example.com" }],
    ["Betreff", { subject: "Ihre Rechnung 4712" }],
  ])("lässt den Hinweis auch stehen, wenn sich nur eines unterscheidet: %s", async (_name, other) => {
    const messageId = "<4711@funknetz.example>";
    await sql`insert into inbox_messages (message_id, sender, subject, skipped, created_at)
      values (${messageId}, 'rechnung@funknetz.example', 'Ihre Rechnung 4711', array['Verarbeitung fehlgeschlagen: Speicher voll'], now() - interval '1 hour')`;
    await deliver({ subject: "Ihre Rechnung 4711", messageId, attachments: [{ filename: "a.pdf", content: pdf("andere") }], ...other });
    expect(await inbox.fetchInbox(actor)).toMatchObject({ documents: 1 });
    expect((await open()).map((mail) => mail.subject)).toEqual(["Ihre Rechnung 4711"]);
  });

  it("erkennt den letzten Versuch auch, wenn das Datum der Mail unlesbar ist", async () => {
    const { message } = await composer.sendMail({
      from: "Funknetz <rechnung@funknetz.example>",
      to: "belege@mustermann.example",
      subject: "Ihre Rechnung 4711",
      messageId: "<datum@funknetz.example>",
      attachments: [{ filename: "kaputt.pdf", content: pdf("datum") }],
    });
    const raw = Buffer.from((message as Buffer).toString("latin1").replace(/^Date: .*\r\n/m, "Date: Di, 29 Dez 2026 08:00:00 +0100\r\n"), "latin1");
    const fetchAgain = async () => {
      box.set(++uid, raw);
      return inbox.fetchInbox(actor);
    };
    await sql`alter table documents add constraint test_kaputt check (filename <> 'kaputt.pdf')`;
    try {
      await fetchAgain();
      await fetchAgain();
    } finally {
      await sql`alter table documents drop constraint test_kaputt`;
    }
    expect(await open()).toHaveLength(1);
    expect(await fetchAgain()).toMatchObject({ documents: 1 });
    expect(await open()).toEqual([]);
  });

  it("begrenzt je Mail Zahl und Länge der Gründe, auch bei früher gespeicherten", async () => {
    const attachments = Array.from({ length: 60 }, (_, n) => ({ filename: `${n}${"a".repeat(2000)}.pdf`, content: Buffer.from("x") }));
    await deliver({ subject: "Viele", attachments });
    expect(await inbox.fetchInbox(actor)).toMatchObject({ messages: 1, skipped: 60 });
    const [mail] = await open();
    expect([mail!.skipped.length, mail!.skipped.at(-1)]).toEqual([50, "und 11 weitere Anhänge"]);
    expect(mail!.skipped[0]).toMatch(/^0a{199}: Erlaubt sind PDF/);

    await leeren(sql)`truncate inbox_dismissals, inbox_messages cascade`;
    await sql`insert into inbox_messages (message_id, sender, subject, skipped)
      select '<alt@x.example>', 'a@x.example', 'Alt', array_agg(n || repeat('b', 5000) order by n) from generate_series(1, 900) n`;
    const [old] = await open();
    expect([old!.skipped.length, Math.max(...old!.skipped.map((reason) => reason.length)), old!.skipped[1]!.slice(0, 2)]).toEqual([50, 1000, "2b"]);
    expect((await protokoll.inboxLog({ limit: 10 })).mails[0]!.skipped).toEqual(old!.skipped);
  });

  it("nennt die Zahl der Mails ohne möglichen Beleg auch nach dem stündlichen Abruf", async () => {
    withoutReceipt.add(await deliver({ subject: "Newsletter" }));
    withoutReceipt.add(await deliver({ subject: "Nur Word" }));
    expect(await inbox.runDueInboxFetch()).toMatchObject({ messages: 0, withoutReceipt: 2 });
    expect((await inbox.inboxSummary()).settings).toMatchObject({ lastWithoutReceipt: 2, lastRejected: 0 });
    box.clear();
    await inbox.runDueInboxFetch();
    expect((await inbox.inboxSummary()).settings).toMatchObject({ lastWithoutReceipt: 0 });
  });
});
