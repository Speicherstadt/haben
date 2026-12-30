import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Form nach developers.lexware.io (Quotations, Order Confirmations, Delivery Notes, Voucherlist); Namen und Beträge erfunden
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../../../../packages/import/test-fixtures/lexoffice/${name}`, import.meta.url), "utf8"));

const QUOTATION = fixture("quotation.json");
const DELIVERY_NOTE = fixture("delivery-note.json");
const CONFIRMATION = { ...QUOTATION, id: "5a1b0c2d-0000-4000-8000-000000000002", voucherNumber: "AB0003", voucherStatus: "open", title: "Auftragsbestätigung" };
const BROKEN = { ...QUOTATION, id: "5a1b0c2d-0000-4000-8000-000000000004", voucherNumber: "AG0002", voucherStatus: "open" };
const DRAFT_ID = "5a1b0c2d-0000-4000-8000-000000000009";
const PDF = new TextEncoder().encode("%PDF-1.4\n% Auftragsdokument\n%%EOF\n");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const pdf = (filename: string) =>
  new Response(PDF, { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${filename}"` } });
const listItem = (doc: Record<string, unknown>, voucherType: string) => ({
  id: doc.id,
  voucherType,
  voucherStatus: doc.voucherStatus,
  voucherNumber: doc.voucherNumber,
  voucherDate: doc.voucherDate,
  contactName: "Musterbau GmbH",
  currency: "EUR",
  archived: false,
});

interface Lage {
  /** HTTP-Status der Belegliste, etwa 403 für einen alten Schlüssel */
  liste?: number;
  /** Das zweite Angebot lässt sich nicht laden */
  kaputt?: boolean;
  /** Lexware Office liefert das PDF des Lieferscheins */
  lieferscheinPdf?: boolean;
  /** Der Lieferschein wurde in Lexware Office geändert */
  lieferschein?: Record<string, unknown>;
  /** Der Schlüssel darf nur die Angebote nicht lesen (403 auf /quotations) */
  angeboteVerboten?: boolean;
  /** Das erste Angebot in anderer Form */
  angebot?: Record<string, unknown>;
}

/** Nachgebaute Public API: ein Angebot, eine Auftragsbestätigung (PDF erst über /document), ein Lieferschein, ein Entwurf */
function fakeApi(lage: Lage, calls: string[]) {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    calls.push(path);
    if (path === "/voucherlist") {
      if (lage.liste) return json({ message: "Forbidden" }, lage.liste);
      if (url.searchParams.get("voucherType") !== "quotation,orderconfirmation,deliverynote") return json({ message: "falsche Arten" }, 400);
      const content =
        url.searchParams.get("archived") === "true"
          ? [listItem(DELIVERY_NOTE, "deliverynote")]
          : [
              listItem(QUOTATION, "quotation"),
              listItem(CONFIRMATION, "orderconfirmation"),
              listItem({ id: DRAFT_ID, voucherStatus: "draft", voucherNumber: "", voucherDate: QUOTATION.voucherDate }, "quotation"),
              listItem(BROKEN, "quotation"),
            ];
      return json({ content, first: true, last: true, totalPages: 1, totalElements: content.length, number: 0, size: 250, numberOfElements: content.length });
    }
    if (lage.angeboteVerboten && path.startsWith("/quotations/")) return json({ message: "Forbidden" }, 403);
    if (path === `/quotations/${QUOTATION.id}`) return json(lage.angebot ?? QUOTATION);
    if (path === `/quotations/${QUOTATION.id}/file`) return pdf("Angebot_AG0001.pdf");
    if (path === `/quotations/${BROKEN.id}`) return lage.kaputt ? json({ message: "kaputt" }, 500) : json(BROKEN);
    if (path === `/quotations/${BROKEN.id}/file`) return pdf("Angebot_AG0002.pdf");
    if (path === `/order-confirmations/${CONFIRMATION.id}`) return json(CONFIRMATION);
    if (path === `/order-confirmations/${CONFIRMATION.id}/document`) return json({ documentFileId: "datei-ab" });
    if (path === "/files/datei-ab") return pdf("Auftragsbestaetigung_AB0003.pdf");
    if (path === `/delivery-notes/${DELIVERY_NOTE.id}`) return json(lage.lieferschein ?? DELIVERY_NOTE);
    if (path === `/delivery-notes/${DELIVERY_NOTE.id}/file` && lage.lieferscheinPdf) return pdf("Lieferschein_LS0007.pdf");
    return json({ message: "Not Found" }, 404);
  }) as typeof fetch;
}

describe.skipIf(!testDatabaseUrl)("Auftragsdokumente aus Lexware Office ins Archiv (Postgres)", () => {
  let sql: postgres.Sql;
  let auftraege: typeof import("./lexoffice-auftraege.ts");
  let orders: typeof import("./orders.ts");
  let exportLegacy: typeof import("./export-legacy.ts");
  let importPkg: typeof import("@haben/import");
  let importId: string;
  const actor = "test-user";

  const run = async (lage: Lage = {}) => {
    const calls: string[] = [];
    const client = new importPkg.LexofficeClient({ apiKey: "schluessel", fetch: fakeApi(lage, calls), minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
    const progress = { failed: [] } as unknown as LexofficeImportProgress;
    await auftraege.importLexofficeOrders(actor, importId, client, progress, new AbortController().signal, async () => {});
    return { progress, calls };
  };
  const documents = () => sql`select d.external_id, d.kind, d.number, d.date::text as date, d.status, d.gross, c.name as kontakt,
      (select string_agg(f.origin || ':' || f.filename, ',') from legacy_order_files f where f.order_id = d.id) as dateien
      from legacy_order_documents d left join contacts c on c.id = d.contact_id where d.source = 'lexoffice' order by d.number`;

  beforeAll(async () => {
    sql = await setupTestDb();
    auftraege = await import("./lexoffice-auftraege.ts");
    // Hier geladen und nicht im Test: Das erste Laden dauert länger als die Frist eines Tests
    orders = await import("./orders.ts");
    exportLegacy = await import("./export-legacy.ts");
    importPkg = await import("@haben/import");
    await sql`select set_config('haben.actor', 'test', false)`;
    await sql`insert into contacts (name, is_customer, lexoffice_id) values ('Musterbau GmbH', true, '97c5794f-8ab2-43ad-b459-c5980b055e4d')`;
    const [row] = await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}') returning id`;
    importId = row!.id as string;
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("legt Angebot, Auftragsbestätigung und Lieferschein mit Kontakt und PDF ab; Entwürfe bleiben draußen, ein Fehler hält nicht auf", async () => {
    const { progress, calls } = await run({ kaputt: true });
    expect(progress.lexofficeOrders).toEqual({ imported: 3, known: 0, withoutPdf: 1, pdfNachgeholt: 0 });
    expect(progress.ignored).toEqual({ drafts: 1 });
    expect(progress.failed).toEqual([
      {
        lexofficeId: `lexoffice/quotation/${BROKEN.id}`,
        number: "AG0002",
        message: expect.stringMatching(/^Auftragsdokument nicht übernommen: .*500/),
      },
    ]);
    expect(calls.some((path) => path.includes(DRAFT_ID))).toBe(false);
    expect((await documents()).map((r) => ({ ...r }))).toEqual([
      {
        external_id: `lexoffice/orderconfirmation/${CONFIRMATION.id}`,
        kind: "AB",
        number: "AB0003",
        date: "2025-09-01",
        status: "open",
        gross: 59_500,
        kontakt: "Musterbau GmbH",
        dateien: "lexoffice:Auftragsbestaetigung_AB0003.pdf",
      },
      {
        external_id: `lexoffice/quotation/${QUOTATION.id}`,
        kind: "AN",
        number: "AG0001",
        date: "2025-09-01",
        status: "accepted",
        gross: 59_500,
        kontakt: "Musterbau GmbH",
        dateien: "lexoffice:Angebot_AG0001.pdf",
      },
      {
        external_id: `lexoffice/deliverynote/${DELIVERY_NOTE.id}`,
        kind: "LI",
        number: "LS0007",
        date: "2025-09-20",
        status: "open",
        gross: null,
        kontakt: null,
        dateien: null,
      },
    ]);
  });

  it("zeigt in der Detailansicht Quelle, Positionen und Verknüpfungen aus Lexware Office", async () => {
    const [row] = await sql`select id from legacy_order_documents where number = 'AG0001'`;
    const detail = await orders.orderDocumentDetail(row!.id as string);
    expect(detail!.document).toMatchObject({
      sourceName: "Lexware Office",
      sourceExternalId: `lexoffice/quotation/${QUOTATION.id}`,
      positions: [{ name: "Einrichtung", quantity: "5", price: "100", taxRate: "19", text: "Lagersoftware vor Ort einrichten" }],
    });
    expect(JSON.parse(detail!.document.relatedObjects)).toEqual([expect.objectContaining({ voucherNumber: "RE1019", voucherType: "invoice" })]);
  });

  it("legt sie im Jahresexport unter lexoffice/auftraege ab und meldet das fehlende PDF", async () => {
    const problems: string[] = [];
    const paths: string[] = [];
    for await (const file of exportLegacy.orderFiles(2025, problems)) paths.push(file.path);
    expect(paths.every((p) => p.startsWith("lexoffice/"))).toBe(true);
    expect(paths).toContain("lexoffice/auftraege.csv");
    expect(paths.some((p) => /^lexoffice\/auftraege\/2025-09-01_AG0001_[0-9a-f]{8}\/[0-9a-f]{8}_Angebot_AG0001\.pdf$/.test(p))).toBe(true);
    expect(problems).toEqual(["Auftragsdokument aus Lexware Office LS0007: PDF fehlt."]);
  });

  it("zweiter Lauf: nichts doppelt, das zuvor gescheiterte Angebot kommt nach, nur das fehlende PDF wird erneut gefragt", async () => {
    const { progress, calls } = await run();
    expect(progress.lexofficeOrders).toEqual({ imported: 1, known: 3, withoutPdf: 0, pdfNachgeholt: 0 });
    expect(progress.failed).toEqual([]);
    expect(calls.filter((path) => path !== "/voucherlist")).toEqual([
      `/quotations/${BROKEN.id}`,
      `/quotations/${BROKEN.id}/file`,
      `/delivery-notes/${DELIVERY_NOTE.id}/file`,
      `/delivery-notes/${DELIVERY_NOTE.id}/document`,
    ]);
    expect((await documents()).map((r) => r.number)).toEqual(["AB0003", "AG0001", "AG0002", "LS0007"]);
  });

  it("hängt ein später geliefertes PDF nicht an, wenn sich das Dokument seit der Archivierung geändert hat", async () => {
    const lieferschein = { ...DELIVERY_NOTE, lineItems: [{ type: "custom", name: "Regalboden", quantity: 3, unitName: "Stück" }] };
    const { progress } = await run({ lieferscheinPdf: true, lieferschein });
    expect(progress.lexofficeOrders).toMatchObject({ imported: 0, pdfNachgeholt: 0 });
    expect(progress.failed).toEqual([
      {
        lexofficeId: `lexoffice/deliverynote/${DELIVERY_NOTE.id}`,
        number: "LS0007",
        message: "Auftragsdokument nicht übernommen: Seit der Archivierung in Lexware Office geändert. PDF nach Prüfung von Hand nachreichen.",
      },
    ]);
    expect((await documents()).find((r) => r.number === "LS0007")!.dateien).toBeNull();
  });

  it("holt das PDF nach, wenn nur der Status weiter ist", async () => {
    const { progress } = await run({ lieferscheinPdf: true, lieferschein: { ...DELIVERY_NOTE, voucherStatus: "draft", version: 2 } });
    expect(progress.lexofficeOrders).toEqual({ imported: 0, known: 4, withoutPdf: 0, pdfNachgeholt: 1 });
    expect(progress.failed).toEqual([]);
    expect((await documents()).find((r) => r.number === "LS0007")!.dateien).toBe("lexoffice:Lieferschein_LS0007.pdf");
    // Mit PDF fragt der nächste Lauf den Lieferschein nicht mehr ab
    const { calls } = await run({ lieferscheinPdf: true });
    expect(calls.filter((path) => path !== "/voucherlist")).toEqual([]);
  });

  it("ein Schlüssel ohne Zugriff auf Auftragsdokumente (403) hält den Lauf nicht an und nennt den Ausweg", async () => {
    const { progress } = await run({ liste: 403 });
    expect(progress.lexofficeOrders).toEqual({ imported: 0, known: 0, withoutPdf: 0, pdfNachgeholt: 0 });
    expect(progress.failed).toEqual([
      {
        lexofficeId: "lexoffice/auftragsdokumente",
        number: "Auftragsdokumente",
        message: expect.stringContaining("Lege in Lexware Office einen neuen Schlüssel an"),
      },
    ]);
  });

  it("ein ungültiger Schlüssel (401) beendet den Lauf", async () => {
    await expect(run({ liste: 401 })).rejects.toBeInstanceOf(importPkg.LexofficeApiError);
  });

  it("darf der Schlüssel nur die Angebote nicht lesen (403), kommen Auftragsbestätigung und Lieferschein trotzdem ins Archiv", async () => {
    await leeren(sql)`truncate legacy_order_files, legacy_order_documents cascade`;
    const { progress, calls } = await run({ angeboteVerboten: true });
    expect((await documents()).map((r) => r.number)).toEqual(["AB0003", "LS0007"]);
    expect(progress.lexofficeOrders).toEqual({ imported: 2, known: 0, withoutPdf: 1, pdfNachgeholt: 0 });
    // Ein offener Punkt für die Art, nicht je Angebot; nach dem ersten 403 fragt der Lauf kein Angebot mehr an
    expect(progress.failed).toEqual([
      { lexofficeId: "lexoffice/quotation", number: "Angebote", message: expect.stringMatching(/darf Angebote nicht lesen.*neuen Schlüssel/) },
    ]);
    expect(calls.filter((path) => path.startsWith("/quotations/"))).toHaveLength(1);
  });

  it("derselbe Artikel in zwei Positionen: jede Position hat in der Detailansicht ihre eigene Kennung", async () => {
    await leeren(sql)`truncate legacy_order_files, legacy_order_documents cascade`;
    // lineItems[].id ist bei Lexware Office die Kennung des Artikels, nicht der Zeile (developers.lexware.io, Quotations)
    const [position] = QUOTATION.lineItems as Record<string, unknown>[];
    await run({ angebot: { ...QUOTATION, lineItems: [position, { ...position, name: "Einrichtung, zweiter Standort" }] } });
    const [row] = await sql`select id from legacy_order_documents where number = 'AG0001'`;
    const { positions } = (await orders.orderDocumentDetail(row!.id as string))!.document;
    expect(positions.map((p) => p.name)).toEqual(["Einrichtung", "Einrichtung, zweiter Standort"]);
    expect(new Set(positions.map((p) => p.id)).size).toBe(2);
  });
});
