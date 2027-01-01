// Aus der zweiten Runde des TDD-Reviews zu #1911: Änderungen, die das Nachholen des PDFs verhindern müssen. Namen, Nummern und Beträge erfunden.
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

type Doc = Record<string, unknown> & { id: string; voucherNumber: string; address: Record<string, unknown>; lineItems: Record<string, unknown>[] };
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

describe.skipIf(!testDatabaseUrl)("Auftragsdokumente aus Lexware Office: Änderungen vor dem Nachholen des PDFs (Postgres)", () => {
  let sql: postgres.Sql;
  let auftraege: typeof import("./lexoffice-auftraege.ts");
  let importPkg: typeof import("@haben/import");
  let importId: string;

  const lauf = async (art: Art, doc: Doc, mitPdf: boolean) => {
    const client = new importPkg.LexofficeClient({
      apiKey: "schluessel",
      fetch: fakeApi(art, doc, mitPdf),
      minIntervalMs: 0,
      maxRetries: 0,
      sleep: async () => {},
    });
    const progress = { failed: [] } as unknown as LexofficeImportProgress;
    await auftraege.importLexofficeOrders("test-user", importId, client, progress, new AbortController().signal, async () => {});
    return progress;
  };

  /** Erster Lauf: ohne PDF archiviert. Zweiter Lauf: Lexware Office liefert ein PDF, das Dokument ist inzwischen ein anderes. */
  const erwarteGesperrt = async (art: Art, vorher: Doc, nachher: Doc) => {
    expect((await lauf(art, vorher, false)).lexofficeOrders).toEqual({ imported: 1, known: 0, withoutPdf: 1, pdfNachgeholt: 0 });
    const progress = await lauf(art, nachher, true);
    expect((await sql`select filename from legacy_order_files`).map((r) => r.filename)).toEqual([]);
    expect(progress.lexofficeOrders).toMatchObject({ pdfNachgeholt: 0 });
    expect(progress.failed).toEqual([
      {
        lexofficeId: `lexoffice/${art}/${vorher.id}`,
        number: vorher.voucherNumber,
        message: expect.stringContaining("Seit der Archivierung in Lexware Office geändert"),
      },
    ]);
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

  // Die Public API nennt ein Feld ohne Inhalt nicht (developers.lexware.io, Quotations Properties und Order
  // Confirmations Properties: null steht in den Beispielen nur zur Anschauung; im Beispiel „Retrieve a Delivery Note“ hat
  // die zweite Position keine description, die Anschrift keine contactId). Kommt eine Angabe dazu oder fällt sie weg,
  // fehlt der Schlüssel auf einer Seite; über denselben Weg ist das eine Änderung.
  describe("dieselbe Quelle, eine Angabe kommt dazu oder fällt weg", () => {
    const mitBeschreibung = { ...DELIVERY_NOTE, lineItems: [{ ...DELIVERY_NOTE.lineItems[0], description: "Eiche, 80 × 30 cm" }, DELIVERY_NOTE.lineItems[1]!] };
    const mitZusatz = { ...DELIVERY_NOTE, address: { ...DELIVERY_NOTE.address, supplement: "Halle 3, Tor B" } };
    const mitEinleitung = { ...DELIVERY_NOTE, introduction: "Lieferschein zur Rechnung RE1019" };
    const { remark: _schlusstext, ...ohneSchlusstext } = QUOTATION;

    it.each<[string, Art, Doc, Doc]>([
      ["eine Position eine Beschreibung bekommen hat", "deliverynote", DELIVERY_NOTE, mitBeschreibung],
      ["die Anschrift einen Zusatz bekommen hat", "deliverynote", DELIVERY_NOTE, mitZusatz],
      ["der Lieferschein eine Einleitung bekommen hat", "deliverynote", DELIVERY_NOTE, mitEinleitung],
      ["der Schlusstext des Angebots gestrichen ist", "quotation", QUOTATION, ohneSchlusstext as Doc],
    ])("hängt das PDF nicht an, wenn seit der Archivierung %s", async (_was, art, vorher, nachher) => {
      await erwarteGesperrt(art, vorher, nachher);
    });
  });

  // Auch das gehört zum Dokument (developers.lexware.io: deliveryTerms, die Lieferbedingungen, bei Lieferschein
  // und Auftragsbestätigung; paymentConditions mit dem Text der Zahlungsbedingungen bei Angebot und Auftragsbestätigung;
  // shippingConditions mit dem Lieferdatum bei der Auftragsbestätigung).
  describe("Lieferbedingungen, Zahlungsbedingungen und Lieferdatum", () => {
    it.each<[string, Art, Doc, Record<string, unknown>]>([
      ["die Lieferbedingungen des Lieferscheins", "deliverynote", DELIVERY_NOTE, { deliveryTerms: "Abholung ab Werk, keine Lieferung" }],
      ["die Zahlungsbedingungen des Angebots", "quotation", QUOTATION, { paymentConditions: { paymentTermLabel: "Vorkasse", paymentTermDuration: 0 } }],
      [
        "das Lieferdatum der Auftragsbestätigung",
        "orderconfirmation",
        CONFIRMATION,
        { shippingConditions: { shippingDate: "2025-11-28T00:00:00.000+01:00", shippingType: "delivery" } },
      ],
    ])("hängt das PDF nicht an, geändert seit der Archivierung: %s", async (_was, art, vorher, aenderung) => {
      await erwarteGesperrt(art, vorher, { ...vorher, ...aenderung });
    });
  });
});
