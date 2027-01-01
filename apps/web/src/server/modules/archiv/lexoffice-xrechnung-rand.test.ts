import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildEInvoice } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import { zipSync } from "fflate";
import { setTimeout as warte } from "node:timers/promises";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Randfälle zum XML von XRechnungen (#4515): gleichzeitige Aufrufe, dauerhaft fehlende Ansicht, Grenzen beim Nachreichen. Alle Daten erfunden. */
const packages = (path: string) => new URL(`../../../../../../packages/${path}`, import.meta.url);
const VOUCHER = JSON.parse(readFileSync(packages("import/test-fixtures/lexoffice/voucher-gross.json"), "utf8"));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const xrechnung = (number: string) =>
  new TextEncoder().encode(
    readFileSync(packages("dokumente/test-fixtures/e-rechnung/abschlag-xrechnung-ubl.xml"), "utf8").replace(
      "<cbc:ID>2026-034</cbc:ID>",
      `<cbc:ID>${number}</cbc:ID>`,
    ),
  );
const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("Lexware Office: XML von XRechnungen, Randfälle (Postgres)", () => {
  let lex: typeof import("./lexoffice.ts");
  let archive: typeof import("./index.ts");
  let xr: typeof import("./lexoffice-xrechnung.ts");
  let sql: postgres.Sql;
  let importId = "";
  let nr = 0;

  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    const accept = new Headers(init?.headers).get("accept") ?? "";
    if (path === "/profile") return json({ organizationId: "o", companyName: "Testfirma" });
    if (path === "/posting-categories") return json([]);
    if (path === "/articles" || path === "/contacts" || path === "/recurring-templates") return json({ content: [], last: true });
    if (path === "/voucherlist")
      return json({
        content:
          url.searchParams.get("archived") === "true"
            ? []
            : [{ id: VOUCHER.id, voucherType: "purchaseinvoice", voucherStatus: "paid", voucherNumber: "2023-4711" }],
        last: true,
      });
    if (path === `/vouchers/${VOUCHER.id}`) return json({ ...VOUCHER, files: ["datei-1"] });
    // XML-Original kommt, seine PDF-Ansicht scheitert dauerhaft
    if (path === "/files/datei-1" && accept === "*/*") return new Response(xrechnung("2023-4711"), { headers: { "content-type": "application/xml" } });
    if (path === "/files/datei-1") return json({ message: "Fehler" }, 500);
    return json({ message: "not found" }, 404);
  }) as typeof fetch;

  beforeAll(async () => {
    sql = await setupTestDb();
    lex = await import("./lexoffice.ts");
    archive = await import("./index.ts");
    xr = await import("./lexoffice-xrechnung.ts");
    const { LexofficeClient } = await import("@haben/import");
    lex.setLexofficeClientFactory((o) => new LexofficeClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
    await lex.saveApiKey(actor, "schluessel-1234567890-abcdefghij");
    const [row] = await sql`insert into lexoffice_imports (status, progress) values ('fertig', '{}') returning id`;
    importId = row!.id;
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(() => {
    nr += 1;
  });

  /** Archivierter Beleg ohne Datei; Rechnung mit Profil XRechnung oder Eingangsrechnung */
  const beleg = async (werte: { number: string; source?: string; type?: string; raw?: Record<string, unknown>; contact?: string; gross?: number }) => {
    const type = werte.type ?? "invoice";
    const gross = werte.gross ?? 119;
    const [row] =
      await sql`insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values (${`pruef-${nr}`}, ${importId}, ${werte.source ?? "lexoffice"}, ${type}, ${type === "invoice" ? "einnahme" : "ausgabe"}, ${werte.number}, '2025-11-03', 'paid',
        ${werte.contact ?? "Kunde"}, ${gross - 19}, 19, ${gross}, '[]', '[]', ${JSON.stringify(werte.raw ?? { electronicDocumentProfile: "XRechnung" })}::text::jsonb) returning id`;
    return row!.id as string;
  };
  const attach = (id: string, number: string) => archive.attachLexofficeXml(actor, id, { filename: "r.xml", bytes: xrechnung(number) });
  const status = async (id: string) => (await archive.legacyVoucherDetail(id))!.fileState;

  it("schreibt bei dauerhaft fehlender PDF-Ansicht nicht mit jedem Lauf neue Stände und meldet nichts als nachgeladen", async () => {
    await lex.startImport(actor, { wait: true });
    const zaehle = async () =>
      (await sql`select count(*)::int as n from legacy_file_states s join lexoffice_vouchers v on v.id = s.voucher_id where v.lexoffice_id = ${VOUCHER.id}`)[0]!
        .n;
    expect(await zaehle()).toBe(1);
    await lex.startImport(actor, { wait: true });
    await lex.startImport(actor, { wait: true });
    const { progress } = (await lex.latestImport())!;
    expect({ staende: await zaehle(), files: progress.files, nachgeladen: progress.nachgeladen ?? 0 }).toEqual({ staende: 1, files: 0, nachgeladen: 0 });
  });

  it("vermerkt kein Fehlen, wenn das XML während des Laufs von Hand nachgereicht wird", async () => {
    const id = await beleg({ number: "RE-7" });
    // Hält beide Schreiber vor legacy_file_states an: erst das Nachreichen, dann der Vermerk am Ende des Laufs
    let frei = () => {};
    const gesperrt = new Promise<void>((resolve) => (frei = resolve));
    let bereit = () => {};
    const haelt = new Promise<void>((resolve) => (bereit = resolve));
    const sperre = sql.begin(async (tx) => {
      await tx`lock table legacy_file_states in share mode`;
      bereit();
      await gesperrt;
    });
    await haelt;
    const nachreichen = attach(id, "RE-7");
    await warte(1500);
    const vermerk = xr.vermerkeFehlendeXrechnungen(actor, importId, { failed: [] } as never);
    await warte(1500);
    frei();
    await Promise.all([sperre, nachreichen, vermerk]);
    expect(await status(id)).toMatchObject({ status: "vollstaendig", canAttachXml: false });
  });

  it("legt bei gleichzeitigem Nachreichen nur ein XML ab", async () => {
    const id = await beleg({ number: "RE-8" });
    const results = await Promise.allSettled(
      [1, 2, 3].map((n) =>
        archive.attachLexofficeXml(actor, id, {
          filename: `r${n}.xml`,
          bytes: new TextEncoder().encode(`${new TextDecoder().decode(xrechnung("RE-8"))}<!-- ${n} -->`),
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await sql`select 1 from lexoffice_voucher_files where voucher_id = ${id}`).toHaveLength(1);
  });

  it("nimmt kein XML an, solange eine andere Datei des Belegs offen ist", async () => {
    const id = await beleg({ number: "RE-10" });
    await sql`insert into legacy_file_states (voucher_id, import_id, state, role, message, created_by) values (${id}, ${importId}, 'abruf_fehlgeschlagen', 'pdf', 'x', 'test')`;
    await expect(attach(id, "RE-10")).rejects.toThrow("Zu diesem Beleg fehlt noch eine andere Datei.");
    expect((await status(id)).status).toBe("abruf_fehlgeschlagen");
  });

  it("nimmt kein XML an einem Beleg aus einer anderen Quelle an", async () => {
    const id = await beleg({ number: "RE-11", source: "sevdesk" });
    await expect(attach(id, "RE-11")).rejects.toThrow("Beleg nicht gefunden.");
  });

  it("lehnt ein XML über 20 MB ab", async () => {
    const id = await beleg({ number: "RE-12" });
    const text = new TextDecoder().decode(xrechnung("RE-12"));
    const bytes = new TextEncoder().encode(`${text}<!--${"x".repeat(20 * 1024 * 1024)}-->`);
    await expect(archive.attachLexofficeXml(actor, id, { filename: "r.xml", bytes })).rejects.toThrow("Wähle das XML der E-Rechnung.");
  });

  it("lehnt ein XML an einer Buchung ohne Beleg ab, wie es die Belegansicht vorgibt", async () => {
    const id = await beleg({ number: "RE-13", type: "purchaseinvoice", raw: { quelle: "lexware-web", ohneBeleg: true } });
    expect((await status(id)).canAttachXml).toBe(false);
    await expect(attach(id, "RE-13")).rejects.toThrow("keinen Beleg");
  });

  it("nimmt das XML mit BOM an und löst keine externen Entitäten auf", async () => {
    const id = await beleg({ number: "RE-14" });
    const text = new TextDecoder().decode(xrechnung("RE-14"));
    const xxe = text.replace("?>", '?><!DOCTYPE Invoice [<!ENTITY x SYSTEM "file:///etc/hostname">]>').replace("Erika Mustermann", "&x;");
    await expect(archive.attachLexofficeXml(actor, id, { filename: "r.xml", bytes: new TextEncoder().encode(xxe) })).rejects.toThrow();
    await archive.attachLexofficeXml(actor, id, { filename: "../../r.xml", bytes: new TextEncoder().encode(`\uFEFF${text}`) });
    expect((await status(id)).status).toBe("vollstaendig");
  });

  describe("empfangene E-Rechnung in der Sicherung, deren XML Lexware Office nicht herausgibt", () => {
    const PURCHASE = JSON.parse(readFileSync(packages("import/test-fixtures/lexoffice-web/purchase-gross.json"), "utf8"));
    const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    /** Beleg mit eigener Kennung und nur seinem PDF; laut Belegansicht ist er eine E-Rechnung (consideredEInvoice) */
    const uebernehme = async (pdf: Uint8Array, xml: Uint8Array | null = null, id: string = randomUUID()) => {
      const path = `dateien/${id}/1-beleg.pdf`;
      const xmlPath = `dateien/${id}/2-beleg.xml`;
      const entry = {
        ...PURCHASE,
        list: { ...PURCHASE.list, entityId: id },
        files: [
          { path, role: "anhang", mimeType: "application/pdf", filename: "beleg.pdf" },
          ...(xml ? [{ path: xmlPath, role: "xml", mimeType: "application/xml", filename: null }] : []),
        ],
      };
      const bytes = zipSync({
        "manifest.json": encode({ format: "haben-lexware-web", version: 3, part: 1, createdAt: new Date().toISOString(), vouchers: 1, failed: [] }),
        "kontakte.json": encode([]),
        "artikel.json": encode([]),
        [`belege/${id}.json`]: encode(entry),
        [path]: pdf,
        ...(xml && { [xmlPath]: xml }),
      });
      await lex.startWebImport(actor, [{ name: "teil-01.zip", bytes }], { wait: true });
      const [row] = await sql`select id from lexoffice_vouchers where lexoffice_id = ${id}`;
      return row!.id as string;
    };

    it("nennt das fehlende XML und lässt es nachreichen", async () => {
      const id = await uebernehme(new TextEncoder().encode("%PDF-1.4\n% Ansicht\n%%EOF\n"));
      expect(await status(id)).toMatchObject({ status: "anhang_fehlt", canAttachXml: true });
      await attach(id, PURCHASE.list.identificationNumber);
      expect(await status(id)).toMatchObject({ status: "vollstaendig", canAttachXml: false });
    });

    it("holt das XML aus einer späteren Sicherung nach, die es enthält", async () => {
      const pdf = new TextEncoder().encode("%PDF-1.4\n% Ansicht 2\n%%EOF\n");
      const quelle = randomUUID();
      const id = await uebernehme(pdf, null, quelle);
      await uebernehme(pdf, null, quelle);
      expect((await status(id)).status).toBe("anhang_fehlt");
      await uebernehme(pdf, xrechnung("X-1"), quelle);
      expect((await status(id)).status).toBe("vollstaendig");
      expect(await sql`select 1 from lexoffice_voucher_files where voucher_id = ${id} and mime_type = 'application/xml'`).toHaveLength(1);
    });

    it("meldet eine nicht lesbare Archivdatei am Beleg und bricht den Lauf nicht ab", async () => {
      const { pdf } = await buildEInvoice({ ...sampleDocument(), number: "R-UNLESBAR" });
      const id = await uebernehme(pdf);
      const [file] = await sql`select sha256 from lexoffice_voucher_files where voucher_id = ${id}`;
      await (await import("../../storage.ts")).removeFile(file!.sha256);
      await uebernehme(new TextEncoder().encode("%PDF-1.4\n% andere\n%%EOF\n"), xrechnung("X-2"));
      expect(await lex.latestImport()).toMatchObject({
        status: "fertig",
        progress: { failed: [{ message: expect.stringContaining("lässt sich nicht lesen") }] },
      });
    });

    it("meldet nichts, wenn das XML im PDF steckt (ZUGFeRD)", async () => {
      const { pdf } = await buildEInvoice(sampleDocument());
      expect((await status(await uebernehme(pdf))).status).toBe("vollstaendig");
    });
  });
});
