import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SevdeskClient } from "./client.ts";
import { mapSevEmail } from "./emails.ts";
import { type SevEmail, sevEmailFilter, type SevStoredDocument } from "./types-zusatzdaten.ts";

const { Email, Document } = JSON.parse(readFileSync(new URL("../../test-fixtures/sevdesk/buchhaltung-1.0/emails.json", import.meta.url), "utf8")) as {
  Email: { objects: SevEmail[] };
  Document: { objects: SevStoredDocument[] };
};

// #3629: aus sevDesk versendete E-Mails fürs Archiv
describe("Versendete E-Mails aus sevDesk", () => {
  it("liest Empfänger, Text, deutschen Kalendertag, Bezug und Anhänge", () => {
    const text =
      '<p>Guten Tag,</p><p>anbei die Rechnung &amp; der <a href="https://example.com/plan">Plan</a>.</p><table><tbody><tr><td>Betrag</td><td>119,00</td></tr></tbody></table>';
    const email = { ...Email.objects[0]!, to: "einkauf@example.org,buchhaltung@example.org", text };
    expect(mapSevEmail(email, [{ ...Document.objects[0]!, filename: "Lageplan" }])).toMatchObject({
      externalId: "8001",
      date: "2025-12-31",
      objectName: "Invoice",
      objectId: "5003",
      to: "einkauf@example.org,buchhaltung@example.org",
      text: "Guten Tag,\nanbei die Rechnung & der Plan.\nBetrag 119,00",
      html: text,
      attachments: [{ documentId: "3050", filename: "Lageplan.pdf", sha256: expect.stringMatching(/3050$/) }],
    });
  });

  it("lässt Auszeichnungen aus Signaturen weg und löst Umlaute auf", () => {
    const text =
      '<style>p { color: red }</style><!-- Vorlage --><h1>Gr&uuml;&szlig;e</h1>1 &lt; 2<br class="x"><img src="data:image/png;base64,AA"><p>5 &euro;</p>';
    expect(mapSevEmail({ id: 1, text }, null)).toMatchObject({ text: "Grüße\n1 < 2\n5 €", html: text, attachments: null });
  });

  it.each([
    [`<p>Viele Grüße<img alt="Breite > Höhe" src="cid:logo"></p>`, "Viele Grüße"],
    [`Eins<br title='a > b'>Zwei`, "Eins\nZwei"],
    [`<a title=it's>Wie geht's</a>`, "Wie geht's"],
    [`<a href="offen>Text</a>`, "Text"],
    [`<a href="offen>Rechnung im Anhang</a> <a href="https://example.com">Kundenportal</a>`, "Rechnung im Anhang Kundenportal"],
    ["1 < 2 und 3 > 2", "1 < 2 und 3 > 2"],
  ])("entfernt ein Tag ganz, auch mit > in einem Attribut: %s", (text, erwartet) => {
    expect(mapSevEmail({ id: 1, text }, null).text).toBe(erwartet);
  });

  it("verliert keinen Text, wenn ein Attribut selbst ein Tag enthält", () => {
    const text = `<span title='Beispiel: <br class="x">'>Rechnung im Anhang</span> <a href='https://example.com'>Kundenportal</a>`;
    expect(mapSevEmail({ id: 1, text }, null).text).toContain("Rechnung im Anhang Kundenportal");
  });

  it("bleibt bei einem Tag ohne Ende schnell", () => {
    const text = `<a ${'title="x" '.repeat(5_000)}`;
    const start = performance.now();
    mapSevEmail({ id: 1, text }, null);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("kommt mit einer E-Mail ohne Felder zurecht", () => {
    expect(mapSevEmail({ id: 1 }, [])).toMatchObject({ externalId: "1", date: null, objectId: "", to: "", text: "", html: "", attachments: [] });
  });

  it("fragt die Anhänge je E-Mail ab", async () => {
    const urls: URL[] = [];
    const client = new SevdeskClient({
      apiKey: "token",
      minIntervalMs: 0,
      sleep: async () => {},
      fetch: (async (input: RequestInfo | URL) => {
        urls.push(new URL(String(input)));
        return new Response(JSON.stringify({ objects: [] }), { headers: { "content-type": "application/json" } });
      }) as typeof fetch,
    });
    for await (const _ of client.archiveList("Document", sevEmailFilter("8001")));
    expect(urls[0]!.pathname).toBe("/api/v1/Document");
    expect(urls[0]!.searchParams.get("object[id]")).toBe("8001");
    expect(urls[0]!.searchParams.get("object[objectName]")).toBe("Email");
  });
});
