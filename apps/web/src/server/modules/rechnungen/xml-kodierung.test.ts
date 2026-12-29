import { readEInvoiceXml } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { unzipSync } from "fflate";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeseAnfrage } from "../../lese-route.ts";
import { pdfWithXml } from "../../test-pdf.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

vi.mock("../../rollen.ts", () => ({ pruefeZugriff: async () => ({ role: "inhaber" }) }));

const UMLAUTE = "Bäckerei Müßig";
const cii = readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8").replace("Erika Mustermann", UMLAUTE);
const mitAngabe = (encoding: string) => cii.replace(/encoding="utf-8"/i, `encoding="${encoding}"`);
const latin1 = (text: string) => Uint8Array.from(text, (zeichen) => zeichen.codePointAt(0)!);
const utf16 = (text: string) => new Uint8Array(Buffer.from(`\uFEFF${text}`, "utf16le"));

/** So liest ein Empfänger die Datei: in der Kodierung, die ihre Angabe nennt */
const gelesen = async (bytes: Uint8Array, mimeType = "application/xml") => (await readEInvoiceXml({ bytes, mimeType, filename: "rechnung" }))!.xml;

describe.skipIf(!testDatabaseUrl)("Kodierungsangabe ausgegebener E-Rechnungen (#4412, Postgres)", () => {
  let sql: postgres.Sql;
  let route: typeof import("../../../routes/api/rechnung/$id.$datei.ts");
  let db: typeof import("../../db/index.ts");
  let mail: typeof import("./invoice-mail.ts");
  let ablage: typeof import("../ablage/lauf.ts");
  let zip: typeof import("../archiv/rechnungen-zip.ts");
  let foreign: typeof import("./fremdrechnung.ts");
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'soll', 'SKR03', 14, '[]'::jsonb)`;
    const contacts = await import("../stammdaten/contacts.ts");
    ({ id: contactId } = await contacts.createContact("test-user", {
      kundennummer: "",
      name: UMLAUTE,
      strasse: "Marktplatz 3",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    }));
    foreign = await import("./fremdrechnung.ts");
    mail = await import("./invoice-mail.ts");
    ablage = await import("../ablage/lauf.ts");
    zip = await import("../archiv/rechnungen-zip.ts");
    db = await import("../../db/index.ts");
    route = await import("../../../routes/api/rechnung/$id.$datei.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function download(id: string) {
    const { handlers } = route.Route.options.server as { handlers: { GET: (args: LeseAnfrage<"id" | "datei">) => Promise<Response> } };
    const request = new Request(`http://localhost/api/rechnung/${id}/xml?download`);
    const response = await handlers.GET({ request, params: { id, datei: "xml" } });
    expect(response.status).toBe(200);
    return new Uint8Array(await response.arrayBuffer());
  }

  it.each([
    ["ISO-8859-1", "RE-2026-0042", latin1],
    ["UTF-16", "RE-2026-0043", utf16],
  ])("lädt das XML einer aus %s übernommenen Rechnung so herunter, dass seine Angabe stimmt", async (encoding, number, kodiert) => {
    // Was nicht in Latin-1 passt (Anführungszeichen im Fixture), steht als Zeichenreferenz in der Datei
    const xml = mitAngabe(encoding).replace(/[\u0100-\uffff]/g, (zeichen) => `&#${zeichen.codePointAt(0)};`);
    const file = { bytes: pdfWithXml(kodiert(xml)), filename: "rechnung.pdf", mimeType: "application/pdf" };
    const angaben = { number, issueDate: "2026-09-15", dueDate: "2026-09-29", contactId, taxes: [{ rate: 1900, net: 10_000, tax: 1900 }] };
    const vorschlag = await foreign.foreignInvoiceProposal(file);
    const { id } = await foreign.adoptForeignInvoice("test-user", angaben, file.bytes, kleinunternehmerStand, await gelesen(file.bytes, file.mimeType));
    expect(vorschlag.from).toBe("zugferd");
    expect(await gelesen(await download(id))).toContain(`<a:Name>${UMLAUTE}</a:Name>`);
    // Gespeichert bleibt der Text samt ursprünglicher Angabe (GoBD)
    const [row] = await sql`select xml from invoices where id = ${id}`;
    expect(row!.xml).toContain(`encoding="${encoding}"`);
  });

  /** XRechnung mit eigener XML-Datei, deren gespeicherte Angabe `encoding` nennt */
  async function xrechnung(number: string, encoding: string) {
    const [row] = await sql<{ id: string }[]>`
      insert into invoices (status, locked_at, issue_date, due_date, number, format, pdf, xml, xml_sha256)
      values ('final', now(), '2026-09-15', '2026-09-29', ${number}, 'xrechnung-cii', '%PDF-', ${mitAngabe(encoding)}, ${"0".repeat(64)})
      returning id`;
    const { invoices } = db.schema;
    const [invoice] = await db.db.select().from(invoices).where(eq(invoices.id, row!.id));
    return { ...invoice!, number };
  }

  it("gibt Ablage, ZIP und E-Mail dieselben Bytes wie dem Download", async () => {
    const invoice = await xrechnung("RE-2026-0050", "ISO-8859-1");
    const bytes = await download(invoice.id);
    expect(await gelesen(bytes)).toContain(UMLAUTE);

    const anhang = (await mail.invoiceAttachments(invoice)).find((a) => a.filename.endsWith(".xml"))!;
    expect(new Uint8Array(Buffer.from(anhang.content))).toEqual(bytes);

    const datei = (await ablage.fileFor({ ...invoice, previous: null }, "original"))!;
    expect(datei.bytes).toEqual(bytes);
    expect(datei.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));

    const archiv = await zip.rechnungenZip({ suche: "RE-2026-0050" }, new Date("2026-09-30T12:00:00Z"));
    if ("fehler" in archiv) throw new Error(archiv.fehler);
    const dateien = Object.entries(unzipSync(new Uint8Array(await new Response(archiv.strom).arrayBuffer())));
    expect(dateien.find(([name]) => name.endsWith(".xml"))![1]).toEqual(bytes);
  });

  it("behält in der Ablage nach einem Fehlversuch den Namen, erkannt am Prüfwert der gesendeten Bytes", async () => {
    const invoice = await xrechnung("RE-2026-0052", "ISO-8859-1");
    const sha256 = createHash("sha256")
      .update(await download(invoice.id))
      .digest("hex");

    const datei = await ablage.fileFor({ ...invoice, previous: { filename: "Rechnung-vom-ersten-Versuch.xml", sha256 } }, "original");
    expect(datei!.filename).toBe("Rechnung-vom-ersten-Versuch.xml");
  });

  it("lässt das XML mit UTF-8 Byte für Byte, wie es gespeichert ist", async () => {
    const invoice = await xrechnung("RE-2026-0051", "UTF-8");
    expect(await download(invoice.id)).toEqual(new TextEncoder().encode(invoice.xml!));
  });
});
