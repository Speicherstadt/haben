import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { createInterface } from "node:readline";
import { ImapFlow } from "imapflow";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCK, MAX_MAILS, MAX_REPORTS, scanForBounces } from "./bounce-scan.ts";
import { withDeadline } from "./imap-client.ts";

/*
 * Gegen einen nachgebauten IMAP-Server, der jede Zeile mitschreibt: So ist belegt, was Haben im Postfach tut (#4222). Echte Postfächer
 * braucht der Test nicht.
 */

interface Mail {
  uid: number;
  contentType: string;
  status?: string;
  original?: string;
  /** Kopfzeilen der beiden Teile */
  mime?: string;
  received?: string;
  /** Der Server lehnt den Abruf dieses Inhalts ab, `mail` auch schon den der Kopfzeile */
  broken?: "report" | "mail";
  /** Vor mehr als einem Tag angekommen */
  old?: boolean;
  /** So oft schickt der Server die Zeile zur Mail */
  repeated?: number;
  /** Der Server schickt die Kopfzeile dieser Mail ungefragt mit */
  unsolicited?: boolean;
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
const RECEIVED = "28-Dec-2026 10:12:03 +0100";
/** Nummern der Mails eines UID FETCH, etwa „3,5:7“ */
const uidsOf = (range: string) =>
  new Set(
    range.split(",").flatMap((part) => {
      const [from, to = from] = part.split(":").map(Number);
      return Array.from({ length: to! - from! + 1 }, (_, i) => from! + i);
    }),
  );

describe("Durchsicht des Posteingangs (#4222)", () => {
  let server: Server;
  let client: ImapFlow;
  let mails: Mail[] = [];
  let uidValidity = 7;
  /** Der Server beantwortet die Suche nicht */
  let silent = false;
  /** Bei einer Zeile mit diesem Text kann der Server gerade nicht */
  let busyAt = "";
  /** Eine Zeile mit diesem Text lehnt der Server ohne Kennung ab */
  let refuseAt = "";
  /** Bei einer Zeile mit diesem Text trennt der Server die Verbindung */
  let dropAt = "";
  const lines: string[] = [];

  const answer = (line: string): string[] => {
    const uidCommand = / UID (SEARCH|FETCH) (.*)$/.exec(line);
    if (/ EXAMINE | SELECT /.test(line)) return [`* ${mails.length} EXISTS`, `* OK [UIDVALIDITY ${uidValidity}] gilt`, "* FLAGS (\\Seen)"];
    if (/ CAPABILITY$/.test(line)) return ["* CAPABILITY IMAP4rev1"];
    if (/ LIST /.test(line)) return ['* LIST () "/" INBOX'];
    if (uidCommand?.[1] === "SEARCH") {
      const from = Number(/UID (\d+):\*/.exec(uidCommand[2]!)![1]);
      const all = line.includes(" SINCE 28-Nov-2026");
      const hits = mails.filter((mail) => mail.uid >= from && (all || !mail.old)).map((mail) => mail.uid);
      return [`* SEARCH ${(hits.length > 0 ? hits : mails.slice(-1).map((mail) => mail.uid)).join(" ")}`];
    }
    if (uidCommand?.[1] !== "FETCH") return [];
    const [range, ...items] = uidCommand[2]!.split(" ");
    const wanted = uidsOf(range!);
    return mails.flatMap((mail, i) => {
      if (!wanted.has(mail.uid) && !(mail.unsolicited && items.join(" ").includes("HEADER.FIELDS"))) return [];
      if (items.join(" ").includes("HEADER.FIELDS")) {
        const row = `* ${i + 1} FETCH (UID ${mail.uid} BODY[HEADER.FIELDS (Content-Type)] ${literal(`Content-Type: ${mail.contentType}\r\n\r\n`)})`;
        return Array.from({ length: mail.repeated ?? 1 }, () => row);
      }
      const mime = `${mail.mime ?? ""}\r\n`;
      const parts = [`BODY[2.MIME]<0> ${literal(mime)}`, `BODY[2]<0> ${literal(mail.status ?? "")}`];
      parts.push(`BODY[3.MIME]<0> ${literal(mime)}`, `BODY[3]<0> ${literal(mail.original ?? "")}`);
      return [`* ${i + 1} FETCH (UID ${mail.uid} INTERNALDATE "${mail.received ?? RECEIVED}" ${parts.join(" ")})`];
    });
  };
  const refuses = (line: string) => {
    const range = / UID FETCH (\S+) /.exec(line)?.[1];
    const wanted = range ? uidsOf(range) : new Set();
    return mails.some((mail) => wanted.has(mail.uid) && (mail.broken === "mail" || (mail.broken === "report" && !line.includes("HEADER.FIELDS"))));
  };

  beforeEach(async () => {
    lines.length = 0;
    uidValidity = 7;
    silent = false;
    dropAt = "";
    busyAt = "";
    refuseAt = "";
    server = createServer((socket) => {
      socket.on("error", () => {});
      socket.write("* PREAUTH [CAPABILITY IMAP4rev1] bereit\r\n");
      createInterface({ input: socket }).on("line", (line) => {
        lines.push(line);
        const tag = line.split(" ")[0]!;
        if (line.includes(" SEARCH ") && silent) return;
        if (dropAt && line.includes(dropAt)) return void socket.destroy();
        if (busyAt && line.includes(busyAt)) return void socket.write(`${tag} NO [UNAVAILABLE] gerade nicht\r\n`);
        const broken = refuses(line) || (refuseAt !== "" && line.includes(refuseAt));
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
    expect(sent).toContain(" SINCE 28-Nov-2026");
    expect(sent).not.toMatch(/ (SELECT|STORE|MOVE|COPY|EXPUNGE|APPEND|CREATE|DELETE) /);
    // Ohne PEEK gälte die Mail danach als gelesen (RFC 9051, 6.4.5)
    expect(sent).not.toMatch(/BODY\[|RFC822/);
    // Der Inhalt wird nur vom Bericht geladen, höchstens 64 KB je Teil
    const parts = ["2.MIME", "2", "3.MIME", "3"].map((part) => `BODY.PEEK[${part}]<0.65536>`).join(" ");
    expect(lines.filter((line) => line.includes("BODY.PEEK[2]")).map((line) => line.replace(/^\S+ /, ""))).toEqual([`UID FETCH 5 (INTERNALDATE UID ${parts})`]);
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

  describe("Mails, die der Server nicht herausgibt", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    beforeEach(() => void log.mockClear());
    afterAll(() => log.mockRestore());

    it.each(["report", "mail"] as const)("liest den Rest und versucht es einen Tag lang noch einmal, danach nicht mehr (%s)", async (broken) => {
      mails = [bounce(3), letter(4), bounce(5, { broken }), bounce(6), letter(7)];
      const first = await scan();
      expect(ids(first)).toEqual(["<mail-3@testfirma.example>", "<mail-6@testfirma.example>"]);
      expect(first.lastUid).toBe(4);
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toUTCString().slice(5, 16).replaceAll(" ", "-").replace(/^0/, "");
      expect(lines.filter((line) => line.includes(" SEARCH ")).at(-1)).toMatch(new RegExp(` SINCE 0?${yesterday}$`));
      expect(log).toHaveBeenCalledOnce();
      expect(log.mock.calls.flat().join(" ")).not.toContain("kunde.example");
      mails[2]!.old = true;
      expect((await scan(first)).lastUid).toBe(7);
    });

    it("geht nicht über Berichte hinweg, die nicht mehr in den Lauf passten", async () => {
      const last = MAX_REPORTS + 5;
      mails = [...Array.from({ length: last }, (_, i) => bounce(i + 1)), { ...letter(last + 1), broken: "mail" }];
      expect((await scan()).lastUid).toBe(MAX_REPORTS);
    });

    it("findet Berichte, die der Server nur einmal ablehnt, beim nächsten Lauf", async () => {
      mails = [bounce(5), letter(6), bounce(7)];
      refuseAt = "BODY.PEEK[2]";
      const first = await scan();
      expect(first).toMatchObject({ lastUid: 4, reports: [] });
      refuseAt = "";
      expect(ids(await scan(first))).toHaveLength(2);
    });

    it("scheitert, wenn er von mehreren Mails nicht einmal eine Kopfzeile herausgibt, und findet die Berichte beim nächsten Lauf", async () => {
      refuseAt = "HEADER.FIELDS";
      mails = [bounce(5), bounce(6), bounce(7)];
      await expect(scan()).rejects.toThrow();
      refuseAt = "";
      expect(ids(await scan())).toHaveLength(3);
    });

    it("liest auch dann den Rest, wenn die Mail allein in ihrem Block steht", async () => {
      mails = [...Array.from({ length: BLOCK }, (_, i) => (i === 0 ? bounce(1) : letter(i + 1))), { ...letter(BLOCK + 1), broken: "mail" }];
      expect(await scan()).toMatchObject({ lastUid: BLOCK, reports: [{}] });
    });
  });

  it("scheitert sofort, wenn der Server drosselt", async () => {
    mails = [bounce(5), bounce(6)];
    const fetch = vi.spyOn(client, "fetch").mockImplementation(() => {
      throw Object.assign(new Error("Request is throttled"), { code: "ETHROTTLE" });
    });
    await expect(scan()).rejects.toThrow("Request is throttled");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(["HEADER.FIELDS", "BODY.PEEK[2]", " UID FETCH 6 "])("scheitert bei einem Verbindungsabbruch bei %s, statt Berichte zu übergehen", async (text) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    dropAt = text;
    mails = [bounce(5), bounce(6)];
    await expect(scan()).rejects.toThrow();
    // An den Mails liegt es nicht
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("scheitert, wenn der Server zwischendurch nicht kann, und findet alle Berichte beim nächsten Lauf", async () => {
    busyAt = " UID FETCH 6 ";
    mails = [bounce(5), bounce(6)];
    await expect(scan()).rejects.toThrow();
    busyAt = "";
    expect(ids(await scan())).toHaveLength(2);
  });

  it("findet Berichte an den Grenzen der Blöcke und nach der höchsten Zahl an Mails im nächsten Lauf", async () => {
    const reports = [1, BLOCK, BLOCK + 1, 2 * BLOCK, MAX_MAILS, MAX_MAILS + 1];
    mails = Array.from({ length: MAX_MAILS + 1 }, (_, i) => (reports.includes(i + 1) ? bounce(i + 1) : letter(i + 1)));
    const first = await scan();
    expect(ids(first)).toEqual(reports.slice(0, -1).map((uid) => `<mail-${uid}@testfirma.example>`));
    expect(first.lastUid).toBe(MAX_MAILS);
    expect(ids(await scan(first))).toEqual([`<mail-${MAX_MAILS + 1}@testfirma.example>`]);
  });

  it("liest einen kodierten Bericht", async () => {
    const encoded = bounce(5, { mime: "Content-Transfer-Encoding: base64" });
    const base64 = (text: string) => Buffer.from(text).toString("base64");
    mails = [{ ...encoded, status: base64(encoded.status!), original: base64(encoded.original!) }];
    expect(ids(await scan())).toEqual(["<mail-5@testfirma.example>"]);
  });

  it("nimmt bei einem unlesbaren Eingangsdatum den Zeitpunkt des Laufs", async () => {
    mails = [bounce(5, { received: "99-Foo-0000 99:99:99 +9999" })];
    const [report] = (await scan()).reports;
    expect(Math.abs(report!.receivedAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("zählt eine Mail einmal, auch wenn der Server sie mehrfach nennt", async () => {
    mails = [bounce(5, { repeated: MAX_REPORTS + 1 }), bounce(6)];
    expect(await scan()).toMatchObject({ lastUid: 6, reports: [{}, {}] });
  });

  it("übergeht Zeilen zu Mails, nach denen es nicht gefragt hat", async () => {
    mails = [bounce(4, { unsolicited: true }), bounce(5)];
    expect(ids(await scan({ uidValidity: 7, lastUid: 4 }))).toEqual(["<mail-5@testfirma.example>"]);
  });

  it("liest je Teil höchstens 64 KB, auch wenn der Server mehr schickt", async () => {
    mails = [bounce(5, { original: `X-Lang: ${"a".repeat(64 * 1024)}\r\nMessage-ID: <mail-5@testfirma.example>\r\n\r\n` })];
    expect(await scan()).toMatchObject({ lastUid: 5, reports: [] });
  });

  it("bricht nach der Frist ab", async () => {
    silent = true;
    await expect(withDeadline(client, 200, () => scan())).rejects.toThrow("Der Mailserver hat zu lange gebraucht.");
    expect(client.usable).toBe(false);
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
