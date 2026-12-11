import { describe, expect, it } from "vitest";
import { MAX_MAIL_SIZE } from "../../grenzen.ts";
import { graphConnector } from "./inbox-graph.ts";

/** Postfach in Microsoft 365, nachgebaut: Ordner, Mails mit MIME und jede Anfrage im Protokoll */
function exchange(options: { pageSize?: number; failFirst?: { status: number; retryAfter?: string } } = {}) {
  const base = "https://graph.microsoft.com/v1.0/users/rechnungen%40firma.example";
  const folders = [
    { id: "f-rechnungen", parent: "inbox", name: "Rechnungen" },
    { id: "f-abgeholt", parent: null, name: "Abgeholt" },
    { id: "f-o-reilly", parent: null, name: "O'Reilly" },
  ];
  const mails = [
    { id: "m/1", folder: "f-rechnungen", from: "stb@kanzlei.example", hasAttachments: true, isRead: false, mime: "Subject: Rechnung\r\n\r\nPDF" },
    { id: "m2", folder: "f-rechnungen", from: "news@shop.example", hasAttachments: false, isRead: false, mime: "Subject: News\r\n\r\nText" },
    { id: "m3", folder: "f-rechnungen", from: "alt@kanzlei.example", hasAttachments: true, isRead: true, mime: "Subject: Alt\r\n\r\nPDF" },
  ];
  const calls: { method: string; url: string; body?: unknown }[] = [];
  let failures = options.failFirst ? 1 : 0;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token-1");
    if (failures > 0 && options.failFirst) {
      failures--;
      return new Response(JSON.stringify({ error: { code: "TooManyRequests", message: "throttled" } }), {
        status: options.failFirst.status,
        headers: options.failFirst.retryAfter ? { "retry-after": options.failFirst.retryAfter } : {},
      });
    }
    const path = decodeURIComponent(url.slice(base.length));
    const filter = new URL(url).searchParams.get("$filter") ?? "";
    const folderList = path.match(/^\/mailFolders(?:\/([^/?]+)\/childFolders)?\?/);
    const messageList = path.match(/^\/mailFolders\/([^/?]+)\/messages\?/);
    const message = path.match(/^\/messages\/([^?]+?)(\/\$value|\/move)?(\?.*)?$/);
    if (folderList) {
      const name = filter.match(/^displayName eq '(.*)'$/)![1]!.replaceAll("''", "'");
      const value = folders.filter((f) => f.parent === (folderList[1] ?? null) && f.name === name).map((f) => ({ id: f.id }));
      return Response.json({ value });
    }
    if (messageList) {
      expect(filter).toBe("receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false");
      const all = mails.filter((m) => m.folder === messageList[1] && !m.isRead);
      const skip = Number(new URL(url).searchParams.get("$skip") ?? 0);
      const size = options.pageSize ?? 100;
      const value = all.slice(skip, skip + size).map((m) => ({ id: m.id, from: { emailAddress: { address: m.from } }, hasAttachments: m.hasAttachments }));
      const next = skip + size < all.length ? `${url.replace(/&\$skip=\d+/, "")}&$skip=${skip + size}` : undefined;
      return Response.json({ value, ...(next ? { "@odata.nextLink": next } : {}) });
    }
    if (message) {
      const mail = mails.find((m) => m.id === message[1]);
      if (!mail) return Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 });
      if (message[2] === "/$value") return new Response(mail.mime);
      if (message[2] === "/move") {
        mail.folder = (JSON.parse(String(init!.body)) as { destinationId: string }).destinationId;
        return Response.json({ id: mail.id }, { status: 201 });
      }
      if (message[3]?.includes("internetMessageHeaders")) return Response.json({ internetMessageHeaders: [{ name: "Subject", value: "Groß" }] });
      if (method === "PATCH") {
        mail.isRead = (JSON.parse(String(init!.body)) as { isRead: boolean }).isRead;
        return Response.json({ id: mail.id });
      }
      if (method === "DELETE") {
        mails.splice(mails.indexOf(mail), 1);
        return new Response(null, { status: 204 });
      }
    }
    return Response.json({ error: { code: "BadRequest", message: path } }, { status: 400 });
  }) as typeof fetch;
  const waits: number[] = [];
  const connect = graphConnector("rechnungen@firma.example", {
    tokenProvider: async () => "token-1",
    fetchFn,
    sleep: async (ms) => void waits.push(ms),
  });
  return { connect, mails, calls, waits };
}

describe("Belege per E-Mail über Microsoft Graph", () => {
  it("findet den Ordner unter dem Posteingang und liefert ungelesene Mails mit Absender und möglichem Beleg", async () => {
    const { connect, calls } = exchange({ pageSize: 1 });
    const connection = await connect("INBOX/Rechnungen");
    expect(calls[0]!.url).toContain("/mailFolders/inbox/childFolders?");
    const uids = await connection.unseen();
    expect(uids).toEqual([1, 2]);
    // Seite für Seite über @odata.nextLink
    expect(calls.filter((c) => c.url.includes("/messages?"))).toHaveLength(2);
    expect(calls[1]!.url).toContain("$orderby=receivedDateTime%20asc");
    const heads = [];
    for await (const head of connection.envelopes(uids)) heads.push(head);
    expect(heads).toEqual([
      { uid: 1, sender: "stb@kanzlei.example", receiptAttachment: true },
      { uid: 2, sender: "news@shop.example", receiptAttachment: false },
    ]);
    // Die Kennung „m/1“ geht kodiert in den Pfad
    expect(await connection.source(1)).toEqual({ bytes: Buffer.from("Subject: Rechnung\r\n\r\nPDF"), tooLarge: false });
    expect(calls.at(-1)!.url).toMatch(/\/messages\/m%2F1\/\$value$/);
  });

  it("nimmt „Posteingang“ als bekannten Ordner und sucht andere Namen mit verdoppeltem Apostroph", async () => {
    const { connect, calls } = exchange();
    await connect("Posteingang");
    expect(calls).toHaveLength(0);
    await connect("O'Reilly");
    expect(new URL(calls[0]!.url).searchParams.get("$filter")).toBe("displayName eq 'O''Reilly'");
    await expect(connect("Gibt es nicht")).rejects.toThrow("Den Ordner „Gibt es nicht“ gibt es im Postfach rechnungen@firma.example nicht.");
  });

  it("markiert gelesen, verschiebt in einen gesuchten Ordner und löscht", async () => {
    const { connect, mails, calls } = exchange();
    const connection = await connect("Posteingang/Rechnungen");
    await connection.unseen();
    await connection.markSeen(2);
    expect(mails.find((m) => m.id === "m2")!.isRead).toBe(true);
    await connection.move(1, "Abgeholt");
    expect(mails.find((m) => m.id === "m/1")!.folder).toBe("f-abgeholt");
    expect(calls.at(-1)).toMatchObject({ method: "POST", body: { destinationId: "f-abgeholt" } });
    await connection.remove(2);
    expect(mails.map((m) => m.id)).toEqual(["m/1", "m3"]);
    await expect(connection.markSeen(9)).rejects.toThrow("Mail 9 ist nicht bekannt.");
  });

  it("lädt eine zu große Mail nicht ganz, sondern nur ihre Kopfzeilen", async () => {
    const { connect, mails } = exchange();
    mails[0]!.mime = `Subject: Groß\r\n\r\n${"x".repeat(MAX_MAIL_SIZE)}`;
    const connection = await connect("INBOX/Rechnungen");
    await connection.unseen();
    expect(await connection.source(1)).toEqual({ bytes: Buffer.from("Subject: Groß\r\n\r\n"), tooLarge: true });
  });

  it("wartet bei Überlastung, was Microsoft verlangt, und erklärt fehlende Rechte auf Deutsch", async () => {
    const throttled = exchange({ failFirst: { status: 429, retryAfter: "2" } });
    await throttled.connect("Abgeholt");
    expect(throttled.waits).toEqual([2000]);

    const forbidden = exchange({ failFirst: { status: 403 } });
    await expect(forbidden.connect("Abgeholt")).rejects.toThrow(
      /Die App darf das Postfach rechnungen@firma\.example nicht lesen\. Prüfe die Berechtigung Mail\.ReadWrite .*\(TooManyRequests: throttled\)/,
    );
  });
});
