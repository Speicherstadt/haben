// Aus dem TDD-Review zu #1911: Fälle, die bis dahin kein Test abdeckte. Namen, Nummern und Beträge erfunden.
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const QUOTATION = JSON.parse(
  readFileSync(new URL("../../../../../../packages/import/test-fixtures/lexoffice/quotation.json", import.meta.url), "utf8"),
) as Record<string, unknown>;
const ZWEITES = { ...QUOTATION, id: "5a1b0c2d-0000-4000-8000-0000000000c2", voucherNumber: "AG0002" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Listeneintrag = { id: unknown; voucherType: string; voucherStatus: string; voucherNumber: unknown; archived: boolean };
const eintrag = (d: Record<string, unknown>, voucherStatus = "open"): Listeneintrag => ({
  id: d.id,
  voucherType: "quotation",
  voucherStatus,
  voucherNumber: d.voucherNumber,
  archived: false,
});

/** Nachgebaute Public API: zwei Angebote in der Belegliste (oder `liste`); `antwort` entscheidet über Dokument und PDF */
function fakeApi(antwort: (path: string) => Response | undefined, liste: Listeneintrag[] = [eintrag(QUOTATION), eintrag(ZWEITES)]) {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    if (path === "/voucherlist") {
      const content = url.searchParams.get("archived") === "true" ? [] : liste;
      return json({ content, first: true, last: true, totalPages: 1, totalElements: content.length, number: 0, size: 250, numberOfElements: content.length });
    }
    return antwort(path) ?? json({ message: "Not Found" }, 404);
  }) as typeof fetch;
}

describe.skipIf(!testDatabaseUrl)("TDD-Review #3950, Gegenproben: Auftragsdokumente aus Lexware Office (Postgres)", () => {
  let sql: postgres.Sql;
  let auftraege: typeof import("./lexoffice-auftraege.ts");
  let importPkg: typeof import("@haben/import");
  let importId: string;

  const lauf = async (antwort: (path: string) => Response | undefined, progress: LexofficeImportProgress, liste?: Listeneintrag[]) => {
    const client = new importPkg.LexofficeClient({
      apiKey: "schluessel",
      fetch: fakeApi(antwort, liste),
      minIntervalMs: 0,
      maxRetries: 0,
      sleep: async () => {},
    });
    await auftraege.importLexofficeOrders("test-user", importId, client, progress, new AbortController().signal, async () => {});
  };
  const leer = () => ({ failed: [] }) as unknown as LexofficeImportProgress;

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

  // Gegenprobe zu `if (!download || !isPdfFile(download.bytes)) return [];` in pdfOf
  it("liefert Lexware Office unter /file kein PDF (Fehlerseite mit Status 200), gilt das PDF als fehlend und nichts wird abgelegt", async () => {
    const progress = leer();
    await lauf((path) => {
      if (path === `/quotations/${String(QUOTATION.id)}` || path === `/quotations/${ZWEITES.id}`) return json(path.endsWith(ZWEITES.id) ? ZWEITES : QUOTATION);
      if (path.endsWith("/file")) return new Response("<html><body>Wartungsarbeiten</body></html>", { headers: { "content-type": "application/pdf" } });
      return undefined;
    }, progress);
    expect(progress.lexofficeOrders).toEqual({ imported: 2, known: 0, withoutPdf: 2, pdfNachgeholt: 0 });
    expect(await sql`select count(*)::int as n from legacy_order_files`).toEqual([{ n: 0 }]);
  });

  // Gegenprobe zu `if (endsRun(error, signal)) throw error;` im catch je Dokument
  it("wird der Schlüssel mitten im Lauf ungültig (401 beim Dokument), endet der Lauf dort: kein offener Punkt, keine weitere Anfrage", async () => {
    const progress = leer();
    const gefragt: string[] = [];
    const run = lauf((path) => {
      gefragt.push(path);
      return json({ message: "Unauthorized" }, 401);
    }, progress);
    await expect(run).rejects.toBeInstanceOf(importPkg.LexofficeApiError);
    expect(gefragt).toEqual([`/quotations/${String(QUOTATION.id)}`]);
    expect(progress.failed).toEqual([]);
  });

  // Gegenprobe zu `progress.ignored = { drafts: (progress.ignored?.drafts ?? 0) + 1 }`
  it("zählt Entwürfe von Auftragsdokumenten zu den schon übergangenen Entwürfen der Belegliste dazu", async () => {
    // Die Belegliste des Laufs hat vorher zwei Entwürfe von Rechnungen übergangen (sammleBelegliste in lexoffice.ts)
    const progress = { failed: [], ignored: { drafts: 2 } } as unknown as LexofficeImportProgress;
    await lauf(() => undefined, progress, [eintrag(QUOTATION, "draft"), eintrag(ZWEITES, "draft")]);
    expect(progress.ignored).toEqual({ drafts: 4 });
    expect(progress.lexofficeOrders).toEqual({ imported: 0, known: 0, withoutPdf: 0, pdfNachgeholt: 0 });
  });

  // Hinweis am Pull Request: Postgres nimmt in text und jsonb weder ein Nullbyte noch ein halbes Surrogatpaar an (wie bei den Artikeln, #3874)
  describe("Zeichen, die Postgres nicht speichert", () => {
    const KAPUTT = "\u0000";
    const HALB = "\ud83d";
    const speicherbar = (progress: LexofficeImportProgress) =>
      sql`update lexoffice_imports set progress = ${JSON.stringify(progress)}::jsonb where id = ${importId}`;

    it("im Text eines Dokuments: Es kommt ohne sie ins Archiv", async () => {
      const mitZeichen = { ...QUOTATION, introduction: `Gern${KAPUTT} bieten wir an${HALB}:`, title: `An${KAPUTT}gebot` };
      const progress = leer();
      await lauf((path) => (path === `/quotations/${String(QUOTATION.id)}` ? json(mitZeichen) : undefined), progress, [eintrag(QUOTATION)]);
      expect(progress.failed).toEqual([]);
      expect(progress.lexofficeOrders).toMatchObject({ imported: 1 });
      const [row] = await sql`select raw->>'introduction' as einleitung, raw->>'title' as titel from legacy_order_documents`;
      expect(row).toEqual({ einleitung: "Gern bieten wir an\ufffd:", titel: "Angebot" });
      await speicherbar(progress);
    });

    it("in der Belegnummer: Das Dokument kommt an, und ein offener Punkt dazu lässt sich speichern", async () => {
      const nummer = `AG${KAPUTT}0001${HALB}`;
      const mitZeichen = { ...QUOTATION, voucherNumber: nummer };
      const progress = leer();
      // Das erste Angebot kommt an, das zweite scheitert am Dokument (404) und steht mit seiner Nummer bei den offenen Punkten
      await lauf((path) => (path === `/quotations/${String(QUOTATION.id)}` ? json(mitZeichen) : undefined), progress, [
        eintrag(mitZeichen),
        eintrag({ ...ZWEITES, voucherNumber: nummer }),
      ]);
      expect((await sql`select number from legacy_order_documents`).map((r) => r.number)).toEqual(["AG0001\ufffd"]);
      expect(progress.failed.map((f) => f.number)).toEqual(["AG0001\ufffd"]);
      await speicherbar(progress);
    });
  });
});
