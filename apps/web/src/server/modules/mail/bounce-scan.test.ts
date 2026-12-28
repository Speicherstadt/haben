import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { createInterface } from "node:readline";
import { ImapFlow } from "imapflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_REPORTS, scanForBounces } from "./bounce-scan.ts";

/*
 * Gegen einen nachgebauten IMAP-Server, der jede Zeile mitschreibt: So ist belegt, was Haben im Postfach tut (#4222). Echte Postfächer
 * braucht der Test nicht.
 */

interface Mail {
  uid: number;
  contentType: string;
  status?: string;
  original?: string;
  /** Der Server lehnt den Abruf des Inhalts ab */
  broken?: boolean;
}

const REPORT = 'multipart/report; report-type=delivery-status; boundary="b"';
const bounce = (uid: number, over: Partial<Mail> = {}): Mail => ({
  uid,
  contentType: REPORT,
  status: `Reporting-MTA: dns; mx.testfirma.example\r\n\r\nFinal-Recipient: rfc822; a@kunde.example\r\nAction: failed\r\nStatus: 5.1.1\r\n`,
  original: `Message-ID: <mail-${uid}@testfirma.example>\r\nSubject: Ihre Rechnung\r\n\r\n`,
  ...over,
});
const letter = (uid: number): Mail => ({ uid, contentType: "text/plain; charset=utf-8" });

const literal = (text: string) => `{${Buffer.byteLength(text)}}\r\n${text}`;
const PART = '("MESSAGE" "DELIVERY-STATUS" NIL NIL NIL "7BIT" 200 NIL NIL NIL NIL)';
const STRUCTURE = `(("TEXT" "PLAIN" NIL NIL NIL "7BIT" 10 1 NIL NIL NIL NIL)${PART}("TEXT" "RFC822-HEADERS" NIL NIL NIL "7BIT" 90 2 NIL NIL NIL NIL) "REPORT" ("REPORT-TYPE" "delivery-status" "BOUNDARY" "b") NIL NIL NIL)`;

describe("Durchsicht des Posteingangs (#4222)", () => {
  let server: Server;
  let client: ImapFlow;
  let mails: Mail[] = [];
  let uidValidity = 7;
  const lines: string[] = [];

  const answer = (line: string): string[] => {
    const uidCommand = / UID (SEARCH|FETCH) (.*)$/.exec(line);
    if (/ EXAMINE | SELECT /.test(line)) return [`* ${mails.length} EXISTS`, `* OK [UIDVALIDITY ${uidValidity}] gilt`, "* FLAGS (\\Seen)"];
    if (/ CAPABILITY$/.test(line)) return ["* CAPABILITY IMAP4rev1"];
    if (/ LIST /.test(line)) return ['* LIST () "/" INBOX'];
    if (uidCommand?.[1] === "SEARCH") {
      const from = Number(/UID (\d+):\*/.exec(uidCommand[2]!)![1]);
      const hits = mails.filter((mail) => mail.uid >= from).map((mail) => mail.uid);
      return [`* SEARCH ${(hits.length > 0 ? hits : mails.slice(-1).map((mail) => mail.uid)).join(" ")}`];
    }
    if (uidCommand?.[1] !== "FETCH") return [];
    const [range, ...items] = uidCommand[2]!.split(" ");
    const wanted = new Set(
      range!.split(",").flatMap((part) => {
        const [from, to = from] = part.split(":").map(Number);
        return Array.from({ length: to! - from! + 1 }, (_, i) => from! + i);
      }),
    );
    return mails.flatMap((mail, i) => {
      if (!wanted.has(mail.uid)) return [];
      if (items.join(" ").includes("HEADER.FIELDS"))
        return [`* ${i + 1} FETCH (UID ${mail.uid} BODY[HEADER.FIELDS (Content-Type)] ${literal(`Content-Type: ${mail.contentType}\r\n\r\n`)})`];
      const parts = `BODY[2]<0> ${literal(mail.status ?? "")} BODY[3]<0> ${literal(mail.original ?? "")}`;
      return [`* ${i + 1} FETCH (UID ${mail.uid} INTERNALDATE "28-Dec-2026 10:12:03 +0100" BODYSTRUCTURE ${STRUCTURE} ${parts})`];
    });
  };

  beforeEach(async () => {
    lines.length = 0;
    uidValidity = 7;
    server = createServer((socket) => {
      socket.on("error", () => {});
      socket.write("* PREAUTH [CAPABILITY IMAP4rev1] bereit\r\n");
      createInterface({ input: socket }).on("line", (line) => {
        lines.push(line);
        const tag = line.split(" ")[0]!;
        const broken = mails.some((mail) => mail.broken && line.includes(` UID FETCH ${mail.uid} `));
        socket.write([...(broken ? [] : answer(line)), `${tag} ${broken ? "NO nicht lesbar" : "OK fertig"}`, ""].join("\r\n"));
      });
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    client = new ImapFlow({ host: "127.0.0.1", port, secure: false, doSTARTTLS: false, auth: { user: "max", pass: "geheim" }, logger: false });
    client.on("error", () => {});
    await client.connect();
  });
  afterEach(async () => {
    await client.logout().catch(() => {});
    server.close();
  });

  const scan = (position: Parameters<typeof scanForBounces>[1] = null) => scanForBounces(client, position, new Date("2026-11-28T00:00:00Z"));
  const ids = (result: Awaited<ReturnType<typeof scan>>) => result.reports.map((r) => r.report.messageId);

  it("liest nur Zustellberichte und verändert das Postfach nicht", async () => {
    mails = [letter(3), bounce(5), letter(9)];
    expect(await scan()).toEqual({
      uidValidity: 7,
      lastUid: 9,
      reports: [{ report: { messageId: "<mail-5@testfirma.example>", failed: ["a@kunde.example"] }, receivedAt: new Date("2026-12-28T09:12:03Z") }],
    });
    const sent = lines.join("\n");
    expect(sent).toContain(" EXAMINE INBOX");
    expect(sent).not.toMatch(/ (SELECT|STORE|MOVE|COPY|EXPUNGE|APPEND|CREATE|DELETE) /);
    // Ohne PEEK gälte die Mail danach als gelesen (RFC 9051, 6.4.5)
    expect(sent).not.toMatch(/BODY\[|RFC822/);
    // Der Inhalt wird nur vom Bericht geladen, höchstens 64 KB je Teil
    expect(lines.filter((line) => line.includes("BODY.PEEK[2]"))).toEqual([
      expect.stringMatching(/ UID FETCH 5 .*BODY\.PEEK\[2\]<0\.65536> BODY\.PEEK\[3\]<0\.65536>/),
    ]);
  });

  it("sieht beim nächsten Lauf nur Neues an", async () => {
    mails = [bounce(5), bounce(9)];
    expect(ids(await scan({ uidValidity: 7, lastUid: 5 }))).toEqual(["<mail-9@testfirma.example>"]);
  });

  it("bleibt ohne neue Mails stehen, obwohl der Server auf „n:*“ die letzte nennt", async () => {
    mails = [bounce(5)];
    expect(await scan({ uidValidity: 7, lastUid: 5 })).toEqual({ uidValidity: 7, lastUid: 5, reports: [] });
  });

  it("beginnt von vorn, wenn der Server die Mails neu nummeriert hat", async () => {
    mails = [bounce(2)];
    uidValidity = 8;
    expect(await scan({ uidValidity: 7, lastUid: 500 })).toMatchObject({ uidValidity: 8, lastUid: 2, reports: [{}] });
  });

  it("übergeht einen Bericht, den der Server nicht herausgibt", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mails = [bounce(5, { broken: true }), bounce(6)];
    expect(ids(await scan())).toEqual(["<mail-6@testfirma.example>"]);
    expect(log.mock.calls.flat().join(" ")).not.toContain("kunde.example");
    log.mockRestore();
  });

  it("liest höchstens so viele Berichte wie erlaubt und den Rest beim nächsten Lauf", async () => {
    mails = Array.from({ length: MAX_REPORTS + 5 }, (_, i) => bounce(10 + i));
    const first = await scan();
    expect(first.reports).toHaveLength(MAX_REPORTS);
    expect(first.lastUid).toBe(10 + MAX_REPORTS - 1);
    expect(ids(await scan(first))).toHaveLength(5);
  });

  it("kommt mit einem leeren Posteingang zurecht", async () => {
    mails = [];
    expect(await scan()).toEqual({ uidValidity: 7, lastUid: 0, reports: [] });
  });
});
