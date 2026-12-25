import { computeInvoiceTotals } from "@haben/core";
import type { InvoiceDocument } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Bestellnummer (BT-13) und Lieferscheinnummer (BT-16) eingehender E-Rechnungen (#3498): hochgeladen über die REST-API als
 * ZUGFeRD-PDF und als XRechnung (CII und UBL), ausgegeben in der Einzelansicht, gefiltert in der Liste. Alle Rechnungen
 * sind erfunden. Die Dateien kommen von Dritten: auch Steuerzeichen, Übergrößen und Musterzeichen sind geprüft.
 */

// Die KI wird nicht aufgerufen; ihre feste Antwort nennt dieselben Schlüssel, damit der Filter sie verwechseln könnte
vi.mock("../belege/extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../belege/extraction.ts")>();
  return {
    ...original,
    extractionAvailable: () => true,
    extractDocument: vi.fn(async () => ({
      extraction: { buyerOrderReference: "4500012345", despatchAdviceReference: "LS-0815" },
      fields: {
        supplierName: "Papierhaus Beispiel GmbH",
        supplierUstId: "",
        invoiceNumber: "KI-1",
        documentDate: "2026-09-29",
        dueDate: null,
        currency: "EUR",
        category: "buero" as const,
        amounts: [{ taxRate: 1900 as const, net: 3857, tax: 733 }],
        warnings: [],
      },
    })),
  };
});

const FORMATE = ["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const;
type Format = (typeof FORMATE)[number];
type Referenzen = NonNullable<InvoiceDocument["references"]>;
type Feld = "buyerOrderReference" | "despatchAdviceReference";

const lines = [{ description: "Druckerpapier", quantity: 1000, unit: "Stk.", unitPrice: 3240, taxRate: 1900 as const }];

const rechnung = (format: Format, number: string, references?: Referenzen): InvoiceDocument => ({
  kind: "rechnung",
  format,
  number,
  issueDate: "2026-09-30",
  dueDate: "2026-10-14",
  paymentTermDays: 14,
  serviceFrom: "2026-09-28",
  serviceTo: "2026-09-28",
  currency: "EUR",
  seller: {
    name: "Papierhaus Beispiel GmbH",
    strasse: "Musterweg 7",
    plz: "20095",
    ort: "Hamburg",
    land: "DE",
    email: "rechnung@papierhaus.example",
    telefon: "+49 40 1234567",
    ustId: "DE123456788",
    iban: "DE02120300000000202051",
  },
  buyer: {
    name: "Testfirma",
    strasse: "Musterstraße 1",
    plz: "93047",
    ort: "Regensburg",
    land: "DE",
    email: "eingang@testfirma.example",
    leitwegId: "04011000-12345-34",
  },
  lines: lines.map((l, i) => ({ ...l, position: i + 1, net: l.unitPrice })),
  totals: computeInvoiceTotals(lines),
  ...(references ? { references } : {}),
});

describe.skipIf(!testDatabaseUrl)("Bestell- und Lieferscheinnummer am Beleg über die REST-API (Postgres, #3498)", () => {
  let api: typeof import("./index.ts");
  let schemas: typeof import("./belege-schemas.ts");
  let apiDocuments: typeof import("./documents.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let belege: typeof import("../belege/index.ts");
  let dokumente: typeof import("@haben/dokumente");
  let sql: postgres.Sql;
  let token = "";
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    schemas = await import("./belege-schemas.ts");
    apiDocuments = await import("./documents.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    belege = await import("../belege/index.ts");
    dokumente = await import("@haben/dokumente");
  }, 30_000);

  afterAll(async () => {
    await apiDocuments?.drainDocumentBackgroundForTests();
    await sql?.end();
  });

  beforeEach(async () => {
    await apiDocuments.drainDocumentBackgroundForTests();
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, journal_lines, journal_entries, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, kontenrahmen) values (1, 'Testfirma', 'SKR03')`;
    token = await tokenMit(["belege:anlegen"]);
  });

  async function tokenMit(scopes: import("../mcp/index.ts").TokenScope[]) {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name: "Dokumentenarchiv", days: 30, scopes }, new Date(), actor)).token;
  }

  async function send(method: string, path: string, body?: BodyInit, mit = token) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, { method, headers: { Authorization: `Bearer ${mit}` }, body }),
    );
    return { status: response.status, json: (await response.json()) as Record<string, unknown> & { error?: { message: string } } };
  }

  async function hochladen(bytes: Uint8Array | string, filename: string) {
    const form = new FormData();
    form.append("datei", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], filename));
    const antwort = await send("POST", "/belege", form);
    expect(antwort.status, JSON.stringify(antwort.json)).toBe(201);
    return schemas.documentSchema.parse(antwort.json);
  }

  /** E-Rechnung wie vom Lieferanten: ZUGFeRD als PDF mit eingebettetem XML, XRechnung als XML; `aendern` verfälscht das XML */
  async function eRechnung(format: Format, nummer: string, references?: Referenzen, aendern: (xml: string) => string = (xml) => xml) {
    const { xml, pdf } = await dokumente.buildEInvoice(rechnung(format, nummer, references));
    return format === "zugferd" ? hochladen(pdf, `${nummer}.pdf`) : hochladen(aendern(xml), `${nummer}.xml`);
  }

  const lesen = async (id: string) => schemas.documentSchema.parse((await send("GET", `/belege/${id}`)).json);

  async function filtern(filter: Partial<Record<Feld | "status" | "limit", string>>) {
    const antwort = await send("GET", `/belege?${new URLSearchParams(filter)}`);
    expect(antwort.status, JSON.stringify(antwort.json)).toBe(200);
    const { total, data } = schemas.documentListSchema.parse(antwort.json);
    return { total, ids: data.map((d) => d.id) };
  }

  it.each(FORMATE)(
    "%s: beide Nummern werden beim Hochladen gelesen und stehen in GET /belege/{id}",
    async (format) => {
      const angelegt = await eRechnung(format, "PH-1", { buyerOrder: "4500012345", sellerOrder: "AN-2026-007", despatchAdvice: "LS-0815" });
      expect(angelegt).toMatchObject({ extractedBy: format === "zugferd" ? "zugferd" : "xrechnung", invoiceNumber: "PH-1" });
      expect(angelegt).toMatchObject({ buyerOrderReference: "4500012345", despatchAdviceReference: "LS-0815" });
      expect(await lesen(angelegt.id)).toMatchObject({ buyerOrderReference: "4500012345", despatchAdviceReference: "LS-0815" });
      expect(await filtern({ buyerOrderReference: "4500012345" })).toEqual({ total: 1, ids: [angelegt.id] });
      expect(await filtern({ despatchAdviceReference: "LS-0815" })).toEqual({ total: 1, ids: [angelegt.id] });
      // Die eigene Auftragsnummer des Lieferanten (BT-14) ist weder das eine noch das andere
      expect((await filtern({ buyerOrderReference: "AN-2026-007" })).total).toBe(0);
    },
    30_000,
  );

  it.each(FORMATE)(
    "%s: ohne die Nummern sind beide leer, mit nur einer die andere",
    async (format) => {
      const ohne = await eRechnung(format, "PH-2");
      expect(ohne).toMatchObject({ buyerOrderReference: "", despatchAdviceReference: "" });
      const nurLieferschein = await eRechnung(format, "PH-3", { despatchAdvice: "LS-1" });
      expect(nurLieferschein).toMatchObject({ buyerOrderReference: "", despatchAdviceReference: "LS-1" });
    },
    30_000,
  );

  it("filtert genau: Teil, andere Schreibweise und das jeweils andere Feld treffen nicht; Filter lassen sich verbinden", async () => {
    const a = await eRechnung("xrechnung-ubl", "PH-10", { buyerOrder: "PO-0012", despatchAdvice: "LS-1" });
    const b = await eRechnung("xrechnung-cii", "PH-11", { buyerOrder: "PO-0012", despatchAdvice: "LS-2" });
    await eRechnung("xrechnung-cii", "PH-12", { buyerOrder: "PO-00123", despatchAdvice: "PO-0012" });
    expect(await filtern({ buyerOrderReference: "PO-0012" })).toEqual({ total: 2, ids: [b.id, a.id] });
    expect(await filtern({ buyerOrderReference: "PO-0012", limit: "1" })).toEqual({ total: 2, ids: [b.id] });
    expect(await filtern({ buyerOrderReference: " PO-0012 " })).toMatchObject({ total: 2 });
    expect(await filtern({ buyerOrderReference: "PO-0012", despatchAdviceReference: "LS-1" })).toEqual({ total: 1, ids: [a.id] });
    expect(await filtern({ buyerOrderReference: "PO-0012", status: "gebucht" })).toEqual({ total: 0, ids: [] });
    for (const knapp of ["PO-001", "po-0012", "PO-0012%", "%", "_", ".*"]) expect((await filtern({ buyerOrderReference: knapp })).total, knapp).toBe(0);
  }, 30_000);

  it("nur E-Rechnungen: KI-Auslesung und von Hand erfasste Belege nennen und treffen nichts, auch mit denselben Schlüsseln", async () => {
    const foto = await hochladen(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 1, 2, 3]), "foto.jpg");
    await apiDocuments.drainDocumentBackgroundForTests();
    expect((await sql`select extraction->>'buyerOrderReference' as nr from documents where id = ${foto.id}`)[0]!.nr).toBe("4500012345");
    for (const herkunft of ["ki", "manuell", null]) {
      await sql`update documents set extracted_by = ${herkunft} where id = ${foto.id}`;
      expect(await lesen(foto.id), String(herkunft)).toMatchObject({ extractedBy: herkunft, buyerOrderReference: "", despatchAdviceReference: "" });
      expect((await filtern({ buyerOrderReference: "4500012345" })).total, String(herkunft)).toBe(0);
      expect((await filtern({ despatchAdviceReference: "LS-0815" })).total, String(herkunft)).toBe(0);
    }
  });

  it("bleiben nach dem Speichern von Hand und am gebuchten Beleg, das Siegel bleibt unberührt", async () => {
    const { id } = await eRechnung("xrechnung-ubl", "PH-20", { buyerOrder: "4500012345", despatchAdvice: "LS-0815" });
    await belege.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Papierhaus Beispiel GmbH",
        supplierUstId: "",
        invoiceNumber: "PH-20",
        documentDate: "2026-09-30",
        dueDate: null,
        category: "buero",
        payment: "bank",
        note: "geprüft",
        amounts: [{ taxRate: 1900, net: 3240, tax: 616 }],
      }),
    );
    await belege.bookDocument(actor, id);
    expect(await lesen(id)).toMatchObject({ status: "gebucht", buyerOrderReference: "4500012345", despatchAdviceReference: "LS-0815" });
    expect(await filtern({ buyerOrderReference: "4500012345", status: "gebucht" })).toEqual({ total: 1, ids: [id] });
    expect(await sql`select befund from haben_integrity_problems() where zeile = ${id}`).toHaveLength(0);
  }, 30_000);

  it("Lesen und Filtern brauchen das Recht belege:lesen, wie die übrigen Angaben", async () => {
    const { id } = await eRechnung("xrechnung-cii", "PH-30", { buyerOrder: "4500012345" });
    const fremd = await tokenMit(["rechnungen:entwuerfe"]);
    expect((await send("GET", "/belege?buyerOrderReference=4500012345", undefined, fremd)).status).toBe(403);
    expect((await send("GET", `/belege/${id}`, undefined, fremd)).status).toBe(403);
    const lesend = await tokenMit(["belege:lesen"]);
    expect((await send("GET", "/belege?buyerOrderReference=4500012345", undefined, lesend)).json).toMatchObject({ total: 1 });
  }, 30_000);

  it.each(["buyerOrderReference", "despatchAdviceReference"] as const)("%s: leer, zu lang und mit Steuerzeichen lehnt der Filter ab", async (feld) => {
    for (const falsch of ["", "   ", "x".repeat(101), "PO\u00000012", "PO\n0012", "PO\u008512", "PO\u202e12", "PO\u200b12"]) {
      const antwort = await send("GET", `/belege?${new URLSearchParams({ [feld]: falsch })}`);
      expect(antwort.status, JSON.stringify(falsch)).toBe(400);
      expect(antwort.json.error!.message).toContain(feld);
    }
    expect((await filtern({ [feld]: "x".repeat(100) })).total).toBe(0);
  });

  it("was die Einzelansicht nennt, findet der Filter: Musterzeichen, Umbrüche, Steuerzeichen und Übergrößen aus der Datei", async () => {
    const faelle: [roh: string, erwartet: string][] = [
      ["&lt;img src=x onerror=alert(1)&gt;", "<img src=x onerror=alert(1)>"],
      ["' or 1=1 --", "' or 1=1 --"],
      ["100%_\\", "100%_\\"],
      ["PO  0012", "PO  0012"],
      ["PO&#10;&#9;0012", "PO 0012"],
      ["&#x85;PO&#x9b;31m&#x7f;12&#x85;", "PO 31m 12"],
      // Ränder, die erst durch Steuerzeichen oder Kürzen entstehen: geschütztes Leerzeichen wie ein einfaches
      ["&#x85;&#xa0;PO-8", "PO-8"],
      ["PO-9&#xa0;&#x85;", "PO-9"],
      [`${"9".repeat(99)}&#xa0;abc`, "9".repeat(99)],
      // Richtungs- und unsichtbare Zeichen fallen weg, sonst stünde die erste Nummer verkehrt herum da
      ["&#x202e;LS-1&#x202c;", "LS-1"],
      ["PO&#x200b;-&#xad;77&#x2066;", "PO-77"],
      ["PO&#xa0;0013", "PO\u00a00013"],
      [`Ü${"9".repeat(5_000)}`, `Ü${"9".repeat(99)}`],
    ];
    for (const [i, [roh, erwartet]] of faelle.entries()) {
      const format = i % 2 === 0 ? "xrechnung-ubl" : "xrechnung-cii";
      const { id } = await eRechnung(format, `PH-4${i}`, { buyerOrder: "PLATZ-13", despatchAdvice: "PLATZ-16" }, (xml) =>
        xml.replace("PLATZ-13", () => roh).replace("PLATZ-16", () => roh),
      );
      expect(await lesen(id), roh.slice(0, 40)).toMatchObject({ buyerOrderReference: erwartet, despatchAdviceReference: erwartet });
      expect(await filtern({ buyerOrderReference: erwartet, despatchAdviceReference: erwartet }), roh.slice(0, 40)).toEqual({ total: 1, ids: [id] });
    }
  }, 60_000);

  it("jedes Steuer-, Format- und Leerzeichen, am Rand, innen und an der Kürzung: Der Filter nimmt die Ausgabe an und findet sie", async () => {
    // Von den Zeichen über U+FFFF (Tags, Noten) je zwei; U+0000 nimmt PostgreSQL gar nicht erst an
    const zeichen = [...Array.from({ length: 0xffff }, (_, i) => i + 1).filter((code) => code < 0xd800 || code > 0xdfff), 0x1d173, 0x1d17a, 0xe0001, 0xe007f]
      .map((code) => String.fromCodePoint(code))
      .filter((z) => /[\p{Cc}\p{Cf}\p{Z}\s]/u.test(z));
    expect(zeichen.length).toBeGreaterThan(110);
    const werte = [...zeichen, "🧾", "e\u0301"].flatMap((z, i) => [
      { buyerOrderReference: `${z}R${i}${z}`, despatchAdviceReference: `\u0085${z}${z}I${i}${z}X${z}\u0085` },
      { buyerOrderReference: `${String(i).padEnd(99, "9")}${z}abc`, despatchAdviceReference: `K${i}${z.repeat(200)}` },
    ]);
    const zeilen = await sql<{ id: string }[]>`
      insert into documents (sha256, filename, mime_type, size, extracted_by, extraction_status, extraction)
      select 'z-' || n, 'r.xml', 'application/xml', 1, 'xrechnung', 'fertig', wert
      from jsonb_array_elements(${JSON.stringify(werte)}::text::jsonb) with ordinality as e(wert, n) order by n returning id`;
    for (const [i, { id }] of zeilen.entries()) {
      const ausgabe = await belege.rechnungsReferenzen(id);
      const name = JSON.stringify(werte[i]);
      expect(Object.values(ausgabe).join(""), name).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/u);
      const { limit: _limit, offset: _offset, ...filter } = schemas.documentQuerySchema.parse(ausgabe);
      expect(filter, name).toEqual(ausgabe);
      // Die Lieferscheinnummer gibt es je Beleg nur einmal, ein Treffer ist also dieser
      expect(await belege.countDocuments(filter), name).toBe(1);
    }
  }, 120_000);
});
