import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sendFile } from "./modules/ablage/senden.ts";
import { imapConnect } from "./modules/belege/inbox-imap.ts";
import { checkEmbedding } from "./modules/eigene-seiten/embedding.ts";
import { smtpTransport } from "./modules/mail/transport-smtp.ts";
import { zielAufloesen } from "./ziel.ts";

/*
 * Eingetragene Ziele außerhalb der Webhooks (die prüft webhooks/ziel.test.ts). 0.0.0.0 erreicht den eigenen Rechner und
 * damit den Empfänger des Tests; käme eine Anfrage dort an, wäre die Sperre wirkungslos.
 */
describe("gesperrte Ziele", () => {
  let server: Server;
  let port: number;
  const angekommen: string[] = [];
  const haben = "https://haben.example.de";
  const datei = { fileField: "datei", header: null, fields: [], file: { bytes: new Uint8Array([1]), filename: "a.pdf", mimeType: "application/pdf" } };

  beforeAll(async () => {
    server = createServer((request, response) => {
      angekommen.push(`${request.headers.host}${request.url}`);
      const nach = new URL(request.url!, "http://localhost").searchParams.get("nach");
      if (nach) response.writeHead(302, { location: nach }).end();
      else response.writeHead(200, { "x-frame-options": "DENY" }).end("{}");
    });
    await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    angekommen.length = 0;
  });

  it("das Archiv bekommt nichts an eine gesperrte Adresse, im eigenen Netz schon", async () => {
    expect(await sendFile({ url: `http://0.0.0.0:${port}/`, ...datei })).toMatchObject({
      ok: false,
      httpStatus: null,
      error: expect.stringContaining("Gesperrte Adresse"),
    });
    expect(angekommen).toEqual([]);
    expect(await sendFile({ url: `http://localhost:${port}/`, ...datei })).toMatchObject({ ok: true, httpStatus: 200 });
    expect(angekommen).toEqual([`localhost:${port}/`]);
  });

  it("host.containers.internal von Podman (169.254.1.2) ist erlaubt, der Rest von Link-Local nicht", async () => {
    for (const host of ["169.254.1.2", "::ffff:169.254.1.2"]) expect(await zielAufloesen(host)).toEqual({ adressen: [host] });
    for (const host of ["169.254.1.1", "169.254.1.3", "169.254.169.254", "::ffff:169.254.1.3"]) expect(await zielAufloesen(host)).toEqual({ gesperrt: host });
  });

  it("die Prüfung einer eigenen Seite folgt einer Weiterleitung nur zu einer erlaubten Adresse", async () => {
    const start = (nach: string) => `http://127.0.0.1:${port}/?nach=${encodeURIComponent(nach)}`;
    expect(await checkEmbedding(start(`http://0.0.0.0:${port}/intern`), haben)).toEqual({ status: "unknown", reason: "unreachable" });
    expect(angekommen.filter((a) => a.endsWith("/intern"))).toEqual([]);
    expect(await checkEmbedding(start("/anmelden"), haben)).toEqual({ status: "blocked", header: "X-Frame-Options: DENY" });
    expect(await checkEmbedding(start(start("file:///etc/hostname")), haben)).toEqual({ status: "unknown", reason: "unreachable" });
  });

  it("die Prüfung einer eigenen Seite endet bei einer Schleife", async () => {
    const schleife = async (url: string) => new Response(null, { status: 302, headers: { location: url } });
    expect(await checkEmbedding(`http://127.0.0.1:${port}/`, haben, schleife)).toEqual({ status: "unknown", reason: "unreachable" });
  });

  it.each(["169.254.169.254", "::ffff:169.254.169.254", "0.0.0.0", "fd00:ec2::254"])(
    "Mailserver %s",
    async (host) => {
      const access = { host, port, security: "starttls" as const, user: "u", password: "p" };
      const mail = { from: { name: "", address: "a@example.com" }, to: "b@example.com", subject: "", text: "", html: "" };
      await expect(
        smtpTransport({ system: access, transport: "smtp", fromAddress: "a@example.com", fromName: "", replyTo: "" }).sendMail(mail),
      ).rejects.toThrow("Gesperrte Adresse");
      const postfach = { host, port, secure: false, username: "u", afterFetch: "seen" } as Parameters<typeof imapConnect>[0];
      await expect(imapConnect(postfach, "p", "INBOX")).rejects.toThrow("Gesperrte Adresse");
      expect(angekommen).toEqual([]);
    },
    20_000,
  );
});
