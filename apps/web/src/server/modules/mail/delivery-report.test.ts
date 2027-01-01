import { describe, expect, it } from "vitest";
import { decodePart, isDeliveryReport, readDeliveryReport } from "./delivery-report.ts";

const MESSAGE_ID = "<6b1f0c1e-3c1f-4a53-9d0e-0f6f5a2b7c11@testfirma.example>";

/** Statusteil wie von Postfix: erst die Angaben zur Mail, dann je Empfänger ein Block (RFC 3464, 2.1) */
const status = (...recipients: string[][]) =>
  [["Reporting-MTA: dns; mail.testfirma.example", "Arrival-Date: Mon, 28 Dec 2026 10:12:03 +0100"], ...recipients].map((b) => b.join("\r\n")).join("\r\n\r\n") +
  "\r\n";
const recipient = (address: string, action: string) => [
  `Final-Recipient: rfc822; ${address}`,
  `Original-Recipient: rfc822;${address}`,
  `Action: ${action}`,
  "Status: 5.1.1",
  "Diagnostic-Code: smtp; 550 5.1.1 User unknown",
];
const original = (messageId = MESSAGE_ID) => `From: rechnung@testfirma.example\r\nMessage-ID: ${messageId}\r\nSubject: Ihre Rechnung\r\n\r\nGuten Tag`;

describe("Zustellbericht nach RFC 3464 (#4222)", () => {
  it("liest die Message-ID der ursprünglichen Mail und nur endgültig gescheiterte Empfänger", () => {
    const text = status(recipient("a@kunde.example", "failed"), recipient("b@kunde.example", "delivered"), recipient("c@kunde.example", "Failed"));
    expect(readDeliveryReport(text, original())).toEqual({ messageId: MESSAGE_ID, failed: ["a@kunde.example", "c@kunde.example"] });
  });

  it.each(["delayed", "delivered", "relayed", "expanded"])("übergeht „%s“", (action) => {
    expect(readDeliveryReport(status(recipient("a@kunde.example", action)), original())).toBeNull();
  });

  it("nennt die Adresse, an die gesendet wurde, neben der, an die der Server des Kunden weitergeleitet hat", () => {
    const block = ["Original-Recipient: rfc822;Info@Kunde.example", "Final-Recipient: rfc822; <max@privat.example>", "Action: failed", "Status: 5.2.2"];
    expect(readDeliveryReport(status(block), original())?.failed).toEqual(["info@kunde.example", "max@privat.example"]);
  });

  it("liest umbrochene Zeilen, reine Zeilenvorschübe und Kopfzeilen in anderer Schreibweise", () => {
    const text = status(["final-recipient: rfc822;\r\n  a@kunde.example", "ACTION:\r\n\tfailed"]).replaceAll("\r\n", "\n");
    expect(readDeliveryReport(text, `Subject: Rechnung\nMessage-Id:\n ${MESSAGE_ID}\n`)).toEqual({ messageId: MESSAGE_ID, failed: ["a@kunde.example"] });
  });

  it("nimmt die Message-ID nur aus dem Kopf der ursprünglichen Mail, nicht aus deren Text", () => {
    const text = `Subject: Fremde Mail\r\n\r\nMessage-ID: ${MESSAGE_ID}\r\n`;
    expect(readDeliveryReport(status(recipient("a@kunde.example", "failed")), text)).toBeNull();
  });

  it.each([
    ["ohne Message-ID", "Subject: Rechnung\r\n\r\n"],
    ["mit Steuerzeichen in der Message-ID", original("<a\u0000b@testfirma.example>")],
    ["mit überlanger Message-ID", original(`<${"a".repeat(1000)}@testfirma.example>`)],
    ["ohne ursprüngliche Mail", ""],
  ])("übergeht einen Bericht %s", (_, text) => {
    expect(readDeliveryReport(status(recipient("a@kunde.example", "failed")), text)).toBeNull();
  });

  it("bleibt bei einem Bericht voller Leerraum und Zeilenumbrüche schnell", () => {
    const start = performance.now();
    for (const text of [" ".repeat(65_536), "\r\n".repeat(32_768), "\n ".repeat(32_768), "Action:".repeat(9000), "=\r".repeat(32_768)]) {
      readDeliveryReport(text, text);
      isDeliveryReport(`Content-Type: multipart/report;${text}`);
      decodePart(Buffer.from(text), "Content-Transfer-Encoding: quoted-printable");
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("Aufbau einer Mail", () => {
  it.each([
    'Content-Type: multipart/report; report-type=delivery-status;\r\n\tboundary="abc"\r\n\r\n',
    'content-type: Multipart/Report;\r\n boundary="abc";\r\n report-type="delivery-status"\r\n\r\n',
  ])("erkennt einen Zustellbericht am Content-Type", (header) => {
    expect(isDeliveryReport(header)).toBe(true);
  });

  it.each([
    "Content-Type: multipart/report; report-type=disposition-notification; boundary=a\r\n\r\n",
    "Content-Type: multipart/mixed; boundary=a\r\n\r\n",
    'Content-Type: text/plain; name="multipart/report; report-type=delivery-status"\r\n\r\n',
    "\r\n",
  ])("übergeht andere Mails: %s", (header) => {
    expect(isDeliveryReport(header)).toBe(false);
  });
});

describe("Kodierung eines Teils", () => {
  it("liest unkodierte Teile, Base64 und Quoted-Printable", () => {
    expect(decodePart(Buffer.from("Action: failed"), "Content-Transfer-Encoding: 7bit\r\n")).toBe("Action: failed");
    expect(decodePart(Buffer.from("Action: failed"), "")).toBe("Action: failed");
    expect(
      decodePart(
        Buffer.from(Buffer.from("Action: failed").toString("base64")),
        "Content-Type: message/delivery-status\r\ncontent-transfer-encoding:\r\n BASE64\r\n",
      ),
    ).toBe("Action: failed");
    expect(decodePart(Buffer.from("Action=3A fai=\r\nled"), "Content-Transfer-Encoding: quoted-printable\r\n")).toBe("Action: failed");
  });
});
