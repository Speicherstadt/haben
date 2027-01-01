// Aus der zweiten Runde des TDD-Reviews zu #1911: Gegenproben zum Vergleich vor dem Nachholen des PDFs. Namen, Nummern und Beträge erfunden.
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

type Doc = Record<string, unknown> & {
  id: string;
  voucherNumber: string;
  voucherDate: string;
  address: Record<string, unknown>;
  lineItems: Record<string, unknown>[];
};
type Art = "quotation" | "orderconfirmation" | "deliverynote";

// Form nach developers.lexware.io (Quotations, Order Confirmations, Delivery Notes, Voucherlist)
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../../../../packages/import/test-fixtures/lexoffice/${name}`, import.meta.url), "utf8")) as Doc;

const QUOTATION = fixture("quotation.json");
const DELIVERY_NOTE = fixture("delivery-note.json");
// Auftragsbestätigung nach „Order Confirmations Properties“: wie das Angebot, ohne Gültigkeit, mit Lieferdatum und Lieferbedingungen
const { expirationDate: _gueltigkeit, ...ohneGueltigkeit } = QUOTATION;
const CONFIRMATION = {
  ...ohneGueltigkeit,
  id: "5a1b0c2d-0000-4000-8000-000000000002",
  voucherNumber: "AB0003",
  voucherStatus: "open",
  title: "Auftragsbestätigung",
  shippingConditions: { shippingDate: "2025-09-15T00:00:00.000+02:00", shippingType: "delivery" },
  deliveryTerms: "Lieferung frei Haus",
} as Doc;

const PFAD: Record<Art, string> = { quotation: "quotations", orderconfirmation: "order-confirmations", deliverynote: "delivery-notes" };
const WEB_ART: Record<Art, string> = { quotation: "Quotation", orderconfirmation: "OrderConfirmation", deliverynote: "DeliveryNote" };
const PDF = new TextEncoder().encode("%PDF-1.4\n% Auftragsdokument\n%%EOF\n");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Nachgebaute Public API mit einem Dokument; `mitPdf` entscheidet, ob /file ein PDF liefert */
function fakeApi(art: Art, doc: Doc, mitPdf: boolean) {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    if (path === "/voucherlist") {
      const content =
        url.searchParams.get("archived") === "true"
          ? []
          : [{ id: doc.id, voucherType: art, voucherStatus: doc.voucherStatus, voucherNumber: doc.voucherNumber, archived: false }];
      return json({ content, first: true, last: true, totalPages: 1, totalElements: content.length, number: 0, size: 250, numberOfElements: content.length });
    }
    if (path === `/${PFAD[art]}/${doc.id}`) return json(doc);
    if (path === `/${PFAD[art]}/${doc.id}/file` && mitPdf) {
      return new Response(PDF, { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${doc.voucherNumber}.pdf"` } });
    }
    return json({ message: "Not Found" }, 404);
  }) as typeof fetch;
}

/**
 * Dasselbe Dokument in der Form der Web-Oberfläche (test-fixtures/lexoffice-web/README.md, papyrus wie in sales-invoice.json
 * und quotation.json): gleiche Nummer, gleicher Tag, gleiche Anschrift, gleiche Positionen, gleiche Summen. Das Belegdatum
 * trägt dort eine Uhrzeit (sales-invoice.json: "2025-11-03T10:16:35.640+01:00"), in der Public API nicht.
 */
function webEintrag(art: Art, doc: Doc, mitPdf: boolean, voucher: Record<string, unknown> = {}) {
  const a = doc.address;
  const total = doc.totalPrice as { totalNetAmount: number; totalGrossAmount: number } | undefined;
  const steuern = (doc.taxAmounts ?? []) as { taxRatePercentage: number; taxAmount: number; netAmount: number }[];
  const pfad = `dateien/${doc.id}/1-${doc.voucherNumber}.pdf`;
  const eintrag = {
    list: {
      entityId: doc.id,
      entityType: "salesvoucher",
      entitySubType: WEB_ART[art],
      identificationNumber: doc.voucherNumber,
      totalGrossAmount: total?.totalGrossAmount,
      billingStatus: doc.voucherStatus,
      archived: false,
      voucherDate: doc.voucherDate,
      createdDate: doc.createdDate,
      contactId: a.contactId,
      contactName: a.name,
      title: doc.title,
    },
    details: {},
    document: {
      id: "d1",
      salesVoucherId: doc.id,
      organizationId: doc.organizationId,
      created: "2025-09-01T07:12:40.118Z",
      lastModified: "2025-09-03T08:01:02.660Z",
      version: doc.version,
      voucher: {
        voucherType: WEB_ART[art],
        relatedVouchers: [],
        billingStatus: doc.voucherStatus,
        identificationNumber: doc.voucherNumber,
        language: "de",
        contactId: a.contactId,
        address: { name: a.name, street: a.street, zip: a.zip, city: a.city, countryAlpha2Code: a.countryCode },
        items: doc.lineItems.map((p) => {
          const preis = p.unitPrice as { netAmount: number; grossAmount: number; taxRatePercentage: number } | undefined;
          return {
            itemType: p.type,
            name: p.name,
            description: p.description,
            quantity: p.quantity,
            unitName: p.unitName,
            netPrice: preis?.netAmount,
            grossPrice: preis?.grossAmount,
            taxRatePercentage: preis?.taxRatePercentage,
            discountPercentage: p.discountPercentage,
            rowAmount: p.lineItemAmount,
          };
        }),
        taxAmounts: steuern.map((t) => ({ percent: t.taxRatePercentage, taxAmount: t.taxAmount, amount: t.netAmount + t.taxAmount })),
        taxType: "net",
        voucherDate: doc.voucherDate.replace("T00:00:00.000", "T10:16:35.640"),
        totalGrossAmount: total?.totalGrossAmount,
        totalNetAmount: total?.totalNetAmount,
        title: doc.title,
        introduction: doc.introduction,
        remark: doc.remark,
        ...voucher,
      },
    },
    files: mitPdf ? [{ path: pfad, role: "pdf", mimeType: "application/pdf", filename: `${doc.voucherNumber}.pdf` }] : [],
  };
  return { pfad, eintrag };
}

describe.skipIf(!testDatabaseUrl)("Auftragsdokumente aus Lexware Office, Gegenproben: Vergleich vor dem Nachholen des PDFs (Postgres)", () => {
  let sql: postgres.Sql;
  let auftraege: typeof import("./lexoffice-auftraege.ts");
  let importPkg: typeof import("@haben/import");
  let importId: string;

  const lauf = async (quelle: import("@haben/import").LexofficeSource) => {
    const progress = { failed: [] } as unknown as LexofficeImportProgress;
    await auftraege.importLexofficeOrders("test-user", importId, quelle, progress, new AbortController().signal, async () => {});
    return progress;
  };
  const api = (art: Art, doc: Doc, mitPdf: boolean) =>
    new importPkg.LexofficeClient({ apiKey: "schluessel", fetch: fakeApi(art, doc, mitPdf), minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
  const sicherung = ({ pfad, eintrag }: ReturnType<typeof webEintrag>, mitPdf: boolean) =>
    importPkg.webExportSource({
      createdAt: "2026-01-05T10:00:00.000Z",
      contacts: [],
      articles: [],
      articlesProblem: null,
      entries: new Map([[eintrag.list.entityId, eintrag as never]]),
      files: new Map(mitPdf ? [[pfad, PDF]] : []),
      failures: new Map(),
      entryDates: new Map(),
    });
  const dateien = async () => (await sql`select filename from legacy_order_files`).map((r) => r.filename as string);

  const ohnePdfArchiviert = async (quelle: import("@haben/import").LexofficeSource) =>
    expect((await lauf(quelle)).lexofficeOrders).toEqual({ imported: 1, known: 0, withoutPdf: 1, pdfNachgeholt: 0 });
  const erwarteGesperrt = async (art: Art, doc: Doc, progress: LexofficeImportProgress) => {
    expect(await dateien()).toEqual([]);
    expect(progress.lexofficeOrders).toMatchObject({ pdfNachgeholt: 0 });
    expect(progress.failed).toEqual([
      {
        lexofficeId: `lexoffice/${art}/${doc.id}`,
        number: doc.voucherNumber,
        message: expect.stringContaining("Seit der Archivierung in Lexware Office geändert"),
      },
    ]);
  };
  const erwarteNachgeholt = async (doc: Doc, progress: LexofficeImportProgress) => {
    expect(progress.failed).toEqual([]);
    expect(progress.lexofficeOrders).toEqual({ imported: 0, known: 1, withoutPdf: 0, pdfNachgeholt: 1 });
    expect(await dateien()).toEqual([`${doc.voucherNumber}.pdf`]);
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    auftraege = await import("./lexoffice-auftraege.ts");
    importPkg = await import("@haben/import");
    await sql`select set_config('haben.actor', 'test', false)`;
    const [row] = await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}') returning id`;
    importId = row!.id as string;
  }, 120_000);

  beforeEach(async () => {
    await leeren(sql)`truncate legacy_order_files, legacy_order_documents cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  // Felder, die sonst kein Test ändert: title, voucherDate, address, totalPrice
  it.each<[string, Record<string, unknown>]>([
    ["der Titel", { title: "Angebot (2. Fassung)" }],
    ["das Belegdatum", { voucherDate: "2025-09-08T00:00:00.000+02:00" }],
    ["die Straße der Anschrift", { address: { ...QUOTATION.address, street: "Nebenstr. 7" } }],
    // Gesamtrabatt von 50,00 €: Die Positionen bleiben, nur die Summen ändern sich (450,00 + 85,50 = 535,50)
    ["die Summe", { totalPrice: { currency: "EUR", totalNetAmount: 450, totalGrossAmount: 535.5, totalTaxAmount: 85.5, totalDiscountAbsolute: 50 } }],
  ])("hängt das PDF nicht an, wenn sich seit der Archivierung %s geändert hat", async (_was, aenderung) => {
    await ohnePdfArchiviert(api("quotation", QUOTATION, false));
    await erwarteGesperrt("quotation", QUOTATION, await lauf(api("quotation", { ...QUOTATION, ...aenderung }, true)));
  });

  // Zahl und Reihenfolge der Positionen
  describe("Positionen", () => {
    const [erste, zweite] = DELIVERY_NOTE.lineItems as [Record<string, unknown>, Record<string, unknown>];
    it.each<[string, Record<string, unknown>[]]>([
      ["um eine am Ende ergänzt", [erste, zweite, { type: "text", name: "Palette bitte zurückgeben" }]],
      ["um die letzte gekürzt", [erste]],
      ["umsortiert", [zweite, erste]],
    ])("hängt das PDF nicht an, wenn die Positionen %s sind", async (_was, lineItems) => {
      await ohnePdfArchiviert(api("deliverynote", DELIVERY_NOTE, false));
      await erwarteGesperrt("deliverynote", DELIVERY_NOTE, await lauf(api("deliverynote", { ...DELIVERY_NOTE, lineItems }, true)));
    });
  });

  // Gegenprobe zu day(d.voucherDate): Das Belegdatum der Web-Oberfläche trägt eine Uhrzeit. Zugleich der verworfene Verdacht,
  // dass ein unveränderter Lieferschein oder eine unveränderte Auftragsbestätigung nach dem Wechsel der Quelle als geändert gilt.
  describe.each<[string, Art, Doc]>([
    ["Angebot", "quotation", QUOTATION],
    ["Auftragsbestätigung", "orderconfirmation", CONFIRMATION],
    ["Lieferschein", "deliverynote", DELIVERY_NOTE],
  ])("Quelle gewechselt, %s unverändert", (_name, art, doc) => {
    it("erst Public API, dann Sicherung: das PDF kommt nach", async () => {
      await ohnePdfArchiviert(api(art, doc, false));
      await erwarteNachgeholt(doc, await lauf(sicherung(webEintrag(art, doc, true), true)));
    });

    it("erst Sicherung, dann Public API: das PDF kommt nach", async () => {
      await ohnePdfArchiviert(sicherung(webEintrag(art, doc, false), false));
      await erwarteNachgeholt(doc, await lauf(api(art, doc, true)));
    });
  });

  // Gegenprobe zu „Leer und null sind dieselbe fehlende Angabe“: Das Beispiel unter Order Confirmations Properties zeigt eine
  // Beschreibung ohne Inhalt als null, hier steht sie in der Sicherung als leerer Text.
  it("hält null aus der Public API und einen leeren Text aus der Sicherung für dieselbe fehlende Angabe", async () => {
    const ohneBeschreibung = { ...QUOTATION, lineItems: [{ ...QUOTATION.lineItems[0], description: null }] } as Doc;
    await ohnePdfArchiviert(api("quotation", ohneBeschreibung, false));
    const web = webEintrag("quotation", QUOTATION, true);
    (web.eintrag.document.voucher.items[0] as { description: unknown }).description = "";
    await erwarteNachgeholt(QUOTATION, await lauf(sicherung(web, true)));
  });

  // Verworfener Verdacht: Quelle gewechselt und das Dokument ist wirklich geändert, in einem Feld, das beide Seiten nennen
  it("erst Public API, dann Sicherung mit anderem Schlusstext: das PDF kommt nicht nach", async () => {
    await ohnePdfArchiviert(api("quotation", QUOTATION, false));
    const web = webEintrag("quotation", QUOTATION, true, { remark: "Preise gültig bei Abnahme bis Jahresende." });
    await erwarteGesperrt("quotation", QUOTATION, await lauf(sicherung(web, true)));
  });
});
