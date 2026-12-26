import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createSecureContext, TLSSocket } from "node:tls";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { imapConnect } from "./modules/belege/inbox-imap.ts";
import { smtpTransport } from "./modules/mail/transport-smtp.ts";

/** Je Name die Antworten der Auflösung nacheinander; die letzte bleibt */
const { namen } = vi.hoisted(() => ({ namen: new Map<string, string[][]>() }));
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    const antworten = namen.get(host) ?? [];
    const adressen = antworten.length > 1 ? antworten.shift()! : antworten[0];
    if (!adressen) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return adressen.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  },
}));

/*
 * Mailserver hinter Namen, die nur dieser Test auflöst: Löste eine Bibliothek den Namen selbst noch einmal auf, käme keine
 * Verbindung zustande. Das Zertifikat gilt nur für mail.example, die Verbindung geht an 127.0.0.1.
 */
describe("Mailserver: verbunden wird mit der geprüften Adresse", () => {
  const dir = mkdtempSync(join(tmpdir(), "haben-ziel-"));
  let cert: string;
  let smtp: Server;
  let imap: Server;
  const zeilen: string[] = [];

  /** Zeilen beantworten; auf STARTTLS mit TLS weiter */
  function gespraech(socket: Socket, antwort: (zeile: string, mitTls: () => void, s: Socket) => void) {
    socket.on("error", () => {});
    const leser = createInterface({ input: socket });
    // readline meldet den Abbruch durch den Client (falsches Zertifikat) noch einmal selbst
    leser.on("error", () => {});
    leser.on("line", (zeile) => {
      zeilen.push(zeile);
      antwort(
        zeile,
        () => {
          leser.close();
          socket.removeAllListeners("data");
          const secureContext = createSecureContext({ cert, key: readFileSync(join(dir, "key.pem")) });
          gespraech(new TLSSocket(socket, { isServer: true, secureContext }), antwort);
        },
        socket,
      );
    });
  }

  beforeAll(async () => {
    const ziel = ["-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"), "-days", "1", "-subj", "/CN=mail.example"];
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", ...ziel, "-addext", "subjectAltName=DNS:mail.example"], { stdio: "ignore" });
    cert = readFileSync(join(dir, "cert.pem"), "utf8");
    smtp = createServer((socket) => {
      socket.write("220 bereit\r\n");
      let daten = false;
      gespraech(socket, (zeile, mitTls, s) => {
        if (daten) {
          if (zeile !== ".") return;
          daten = false;
          s.write("250 angenommen\r\n");
        } else if (zeile.startsWith("EHLO")) s.write(`250-test\r\n250-STARTTLS\r\n250 AUTH PLAIN\r\n`);
        else if (zeile === "STARTTLS") {
          s.write("220 los\r\n");
          mitTls();
        } else if (zeile.startsWith("AUTH")) s.write("235 OK\r\n");
        else if (zeile === "DATA") {
          daten = true;
          s.write("354 weiter\r\n");
        } else s.write("250 OK\r\n");
      });
    });
    imap = createServer((socket) => {
      socket.write("* OK bereit\r\n");
      gespraech(socket, (zeile, mitTls, s) => {
        const [tag, befehl] = zeile.split(" ");
        if (befehl === "CAPABILITY") s.write("* CAPABILITY IMAP4rev1 STARTTLS UIDPLUS\r\n");
        if (befehl === "SELECT") s.write("* 0 EXISTS\r\n");
        s.write(`${tag} OK fertig\r\n`);
        if (befehl === "STARTTLS") mitTls();
      });
    });
    for (const server of [smtp, imap]) await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });

  afterAll(async () => {
    for (const server of [smtp, imap]) server.close();
    rmSync(dir, { recursive: true });
  });

  beforeEach(() => {
    zeilen.length = 0;
    namen.clear();
  });

  const port = (server: Server) => (server.address() as AddressInfo).port;
  const mail = { from: { name: "", address: "a@example.com" }, to: "b@example.com", subject: "", text: "Hallo", html: "" };
  const senden = (host: string) => {
    const system = { host, port: port(smtp), security: "starttls" as const, user: "u", password: "p" };
    return smtpTransport({ system, transport: "smtp", fromAddress: "a@example.com", fromName: "", replyTo: "" }, cert).sendMail(mail);
  };
  const postfach = async (host: string) => {
    const zugang = { host, port: port(imap), secure: false, username: "u", afterFetch: "seen" } as Parameters<typeof imapConnect>[0];
    await (await imapConnect(zugang, "p", "INBOX", cert)).close();
  };

  it.each([
    ["SMTP", senden, "AUTH"],
    ["IMAP", postfach, "LOGIN"],
  ] as const)(
    "%s",
    async (_art, verbinden, anmeldung) => {
      // Erst eine erlaubte, dann eine gesperrte Adresse: Nur die geprüfte Antwort zählt
      namen.set("mail.example", [["127.0.0.1"], ["169.254.169.254"]]);
      await verbinden("mail.example");
      expect(zeilen.join("\n")).toContain(anmeldung);

      // Nicht erreichbar über IPv6 und eine zweite IPv4-Adresse: die nächste
      namen.set("mail.example", [["::1", "127.0.0.2", "127.0.0.1"]]);
      await verbinden("mail.example");

      // Das Zertifikat gilt für den Namen, nicht für die Adresse; vor der Anmeldung ist Schluss
      zeilen.length = 0;
      namen.set("anders.example", [["127.0.0.1"]]);
      await expect(verbinden("anders.example")).rejects.toThrow();
      expect(zeilen).toContain(zeilen.find((z) => z.endsWith("STARTTLS")));
      expect(zeilen.join("\n")).not.toContain(anmeldung);

      await expect(verbinden("weg.example")).rejects.toThrow("ENOTFOUND");
      namen.set("teils.example", [["127.0.0.1", "169.254.169.254"]]);
      await expect(verbinden("teils.example")).rejects.toThrow("Gesperrte Adresse");
    },
    60_000,
  );

  it("nennt bei mehreren nicht erreichbaren Adressen den Grund", async () => {
    namen.set("mail.example", [["127.0.0.2", "127.0.0.3"]]);
    await expect(senden("mail.example")).rejects.toThrow("ECONNREFUSED");
    await expect(postfach("mail.example")).rejects.toThrow("ECONNREFUSED");
  });
});
