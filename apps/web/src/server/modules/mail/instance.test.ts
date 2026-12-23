import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createServer } from "node:tls";
import { simpleParser } from "mailparser";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { makeTestCertificate } from "./graph/zertifikat-testhilfe.ts";
import { smtpTransport } from "./transport-smtp.ts";
import { setMailTransportForTests } from "./transport.ts";

const cert = makeTestCertificate(30, true);
const password = "Instanz-Passwort-2758";
const username = "smtp-nutzer-2758";
const address = "ausgang@firma.example";
const actor = "inhaber";
const owner = "max@firma.example";

/** Lokaler SMTP-Server mit TLS und AUTH PLAIN. Nimmt nichts ohne die beiden Vorgaben aus der Umgebung an. */
function smtpServer(messages: string[]) {
  return createServer({ cert: cert!.certificatePem, key: cert!.privateKeyPem }, (socket) => {
    let lines: string[] | null = null;
    let authenticated = false;
    socket.write("220 localhost ESMTP\r\n");
    createInterface({ input: socket, crlfDelay: Infinity }).on("line", (line) => {
      if (lines && line !== ".") {
        lines.push(line);
        return;
      }
      if (lines) {
        messages.push(lines.join("\r\n"));
        lines = null;
        socket.write("250 OK\r\n");
        return;
      }
      if (line.startsWith("EHLO ")) socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
      else if (line.startsWith("AUTH PLAIN ")) {
        authenticated = Buffer.from(line.slice(11), "base64").toString() === `\0${username}\0${password}`;
        socket.write(authenticated ? "235 OK\r\n" : "535 Abgelehnt\r\n");
      } else if (line === "QUIT") socket.end("221 Bye\r\n");
      else if (!authenticated) socket.write("530 Anmeldung fehlt\r\n");
      else if (line === "DATA") {
        lines = [];
        socket.write("354 Los\r\n");
      } else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:")) socket.write("250 OK\r\n");
      else socket.write("500 Unbekannt\r\n");
    });
  });
}

describe.skipIf(!testDatabaseUrl || !cert)("Vorgegebener SMTP-Zugang (TLS, Postgres)", () => {
  let sql: postgres.Sql;
  let server: ReturnType<typeof smtpServer>;
  let mail: typeof import("./index.ts");
  let dir: string;
  const messages: string[] = [];
  beforeAll(async () => {
    sql = await setupTestDb();
    server = smtpServer(messages);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const location = server.address();
    if (!location || typeof location === "string") throw new Error("SMTP-Port fehlt");
    dir = mkdtempSync(join(tmpdir(), "haben-smtp-"));
    const path = join(dir, "passwort");
    writeFileSync(path, password + "\n");
    for (const [key, value] of Object.entries({
      HABEN_MAIL_SMTP_HOST: "127.0.0.1",
      HABEN_MAIL_SMTP_PORT: String(location.port),
      HABEN_MAIL_SMTP_SECURE: "true",
      HABEN_MAIL_SMTP_USER: username,
      HABEN_MAIL_SMTP_PASSWORD_FILE: path,
      HABEN_MAIL_SMTP_PASSWORD: "",
      HABEN_MAIL_FROM: `Rechnung <${address}>`,
      HABEN_SYSTEM_MAIL_FROM: "system@betreiber.example",
      HABEN_SYSTEM_SMTP_URL: "smtp://127.0.0.1:1",
    }))
      vi.stubEnv(key, value);
    mail = await import("./index.ts");
    setMailTransportForTests((settings) => smtpTransport(settings, cert!.certificatePem));
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Max', ${owner},'inhaber')`;
  }, 30_000);
  afterAll(async () => {
    server?.close();
    vi.unstubAllEnvs();
    if (dir) rmSync(dir, { recursive: true, force: true });
    await sql?.end();
  });
  it("sendet Test-Mail und Rechnung mit PDF über die Instanz, ohne eingetragenen Zugang", async () => {
    expect(await mail.systemRecipient()).toBeNull();
    expect(await sql`select * from mail_settings`).toHaveLength(0);
    expect((await mail.sendTestMail(actor)).ok).toBe(true);
    const [invoice] = await sql`insert into invoices (issue_date, due_date, net, tax, gross, pdf)
      values ('2026-01-10', '2026-01-24', 10000, 1900, 11900, ${Buffer.from("%PDF-1.7")}) returning id`;
    await sql`insert into invoice_lines (invoice_id, position, description, quantity, unit, unit_price, tax_rate, net)
      values (${invoice!.id}, 1, 'Beratung', 1000, 'h', 10000, 1900, 10000)`;
    await sql`insert into invoice_taxes (invoice_id, rate, base, tax) values (${invoice!.id}, 1900, 10000, 1900)`;
    await sql`update invoices set status = 'final', number = '2026-001', locked_at = now() where id = ${invoice!.id}`;
    const { sendInvoiceMail } = await import("../rechnungen/invoice-mail.ts");
    expect((await sendInvoiceMail(actor, invoice!.id, { to: "kunde@example.org", subject: "Rechnung", body: "Ihre Rechnung", copyToMe: true })).ok).toBe(true);
    expect(messages).toHaveLength(2);
    const test = await simpleParser(messages[0]!);
    expect(test.from?.value).toEqual([{ address, name: "Rechnung" }]);
    expect(test.to).toMatchObject({ value: [{ address: owner }] });
    const invoiceMail = await simpleParser(messages[1]!);
    expect(invoiceMail.to).toMatchObject({ value: [{ address: "kunde@example.org" }] });
    expect(invoiceMail.attachments[0]?.content.toString()).toBe("%PDF-1.7");
  }, 30_000);
  it("speichert Vorlagen und Vorlieben auch ohne Zugang, gibt keine Vorgaben preis", async () => {
    await mail.saveMailTemplates(actor, { templates: { "rechnung:de": { subject: "Unsere Rechnung", body: "Danke" } }, namedTemplates: [] });
    await mail.saveMailPreferences(actor, {
      reminderTo: "erinnerung@firma.example",
      replyTo: "antwort@firma.example",
      remindersEnabled: true,
      reminderDays: [7],
    });
    const summary = await mail.mailSettingsSummary();
    expect(summary).toMatchObject({
      managed: true,
      reminderTo: "erinnerung@firma.example",
      replyTo: "antwort@firma.example",
      templates: { "rechnung:de": { subject: "Unsere Rechnung" } },
    });
    const stored = await sql`select * from mail_settings`;
    expect(stored[0]).toMatchObject({ transport: "instance", ciphertext: null });
    const all = JSON.stringify([summary, stored, await sql`select * from mail_log`, await sql`select * from audit_log`]);
    for (const value of [password, username, address, "127.0.0.1"]) expect(all).not.toContain(value);
  });
  it("überstimmt einen vorhandenen Zugang und schützt ihn vor Überschreiben und Löschen", async () => {
    await sql`delete from mail_settings`;
    await sql`insert into mail_settings (host,port,secure,username,ciphertext,from_address,reminder_to,imap_host)
    values('alt.example',465,true,'alt',${Buffer.from("alt")},'alt@example.org','alt@firma.example','fremd.example')`;
    await expect(mail.deleteMailSettings(actor)).rejects.toThrow("Konfiguration");
    await expect(
      mail.saveMailSettings(actor, {
        host: "neu.example",
        port: 465,
        secure: true,
        username: "neu",
        password: "neu",
        fromAddress: owner,
        reminderTo: owner,
        remindersEnabled: true,
        reminderDays: [1],
      }),
    ).rejects.toThrow("Konfiguration");
    expect((await mail.sendTestMail(actor)).ok).toBe(true);
    const test = await simpleParser(messages.at(-1)!);
    expect(test.from?.value).toEqual([{ address, name: "Rechnung" }]);
    expect(test.to).toMatchObject({ value: [{ address: "alt@firma.example" }] });
    expect(await mail.loadMailSettings()).toMatchObject({ imapHost: "" });
    expect(await sql`select host,imap_host from mail_settings`).toEqual([{ host: "alt.example", imap_host: "fremd.example" }]);
  });
});
