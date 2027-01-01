import { readFileSync } from "node:fs";
import { zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* XML von E-Rechnungen (#4515) über mehrere Läufe, auch im Wechsel zwischen Public API und Sicherung. Alle Daten erfunden. */
type Obj = Record<string, unknown>;
const packages = (path: string) => new URL(`../../../../../../packages/${path}`, import.meta.url);
const fixture = (name: string) => JSON.parse(readFileSync(packages(`import/test-fixtures/lexoffice-web/${name}`), "utf8"));
const PURCHASE = fixture("purchase-gross.json");
const SALES = fixture("sales-invoice.json");
const UBL = readFileSync(packages("dokumente/test-fixtures/e-rechnung/abschlag-xrechnung-ubl.xml"), "utf8");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const pdfText = (name: string) => `%PDF-1.4\n% ${name}\n%%EOF\n`;
const xmlText = (name: string) => `${UBL}<!-- ${name} -->`;
const pdf = (name: string) => new Response(pdfText(name), { headers: { "content-type": "application/pdf" } });
const xml = (name: string) => new Response(xmlText(name), { headers: { "content-type": "application/xml" } });
const encode = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));
const actor = "test-user";
const eingangId = PURCHASE.list.entityId as string;
const ausgangId = SALES.list.entityId as string;

/** `fehlt`: Die Sicherung nennt die Datei, enthält sie aber nicht */
type Datei = { name: string; role: string; text: string; mimeType?: string; fehlt?: boolean };
/** Sicherung mit der Eingangsrechnung und diesen Dateien */
const sicherung = (files: Datei[], eingang: Obj = PURCHASE) => [
  {
    name: "teil-01.zip",
    bytes: zipSync({
      "manifest.json": encode({ format: "haben-lexware-web", version: 3, part: 1, createdAt: new Date().toISOString(), vouchers: 1, failed: [] }),
      "kontakte.json": encode([]),
      "artikel.json": encode([]),
      [`belege/${eingangId}.json`]: encode({
        ...eingang,
        files: files.map(({ name, role, mimeType }) => ({
          path: `dateien/${eingangId}/${name}`,
          role,
          mimeType: mimeType ?? (name.endsWith("xml") ? "application/xml" : "application/pdf"),
          filename: name,
        })),
      }),
      ...Object.fromEntries(files.filter((d) => !d.fehlt).map(({ name, text }) => [`dateien/${eingangId}/${name}`, encode(text)])),
    }),
  },
];
const PDF_DATEI = { name: "1-b.pdf", role: "anhang", text: pdfText("a") };
const XML_DATEI = { name: "2-b.xml", role: "xml", text: xmlText("a") };

describe.skipIf(!testDatabaseUrl)("Lexware Office: XML über mehrere Läufe und Quellen (Postgres)", () => {
  let lex: typeof import("./lexoffice.ts");
  let archive: typeof import("./index.ts");
  let quelle: typeof import("@haben/import");
  let sql: postgres.Sql;
  let item: Obj = {};
  let doc: Obj = {};
  let asked: string[] = [];
  let answer: (file: string, accept: string) => Response = (file) => pdf(file);

  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    const accept = new Headers(init?.headers).get("accept") ?? "";
    if (path === "/profile") return json({ organizationId: "o", companyName: "Testfirma" });
    if (path === "/posting-categories") return json([]);
    if (path === "/articles" || path === "/contacts" || path === "/recurring-templates") return json({ content: [], last: true });
    if (path === "/voucherlist") {
      const leer = url.searchParams.get("archived") === "true" || url.searchParams.get("voucherType")!.includes("quotation");
      return json({ content: leer ? [] : [item], last: true });
    }
    if (path === `/vouchers/${eingangId}` || path === `/invoices/${ausgangId}`) return json(doc);
    if (path === `/invoices/${ausgangId}/file`) return answer("ausgang", accept);
    if (path.startsWith("/files/")) {
      asked.push(path.slice("/files/".length));
      return answer(path.slice("/files/".length), accept);
    }
    return json({ message: "not found" }, 404);
  }) as typeof fetch;

  const stand = async () => {
    const [row] = await sql`select id from lexoffice_vouchers`;
    const { fileState, files } = (await archive.legacyVoucherDetail(row!.id))!;
    return { status: fileState.status, canAttachXml: fileState.canAttachXml, staende: fileState.history.length, rollen: files.map((f) => f.role) };
  };
  const api = async () => {
    await lex.startImport(actor, { wait: true });
    return stand();
  };
  const web = async (files: Parameters<typeof sicherung>[0]) => {
    await lex.startWebImport(actor, sicherung(files), { wait: true });
    return stand();
  };
  /** Derselbe Beleg, wie ihn die Public API nennt */
  const eingang = async (files: string[]) => {
    const { quelle: _quelle, web: _web, ...rest } = (await quelle.webExportSource(quelle.readWebExport(sicherung([]))).voucher(eingangId)) as Obj;
    doc = { ...rest, files };
    item = { id: eingangId, voucherType: "purchaseinvoice", voucherStatus: "open", voucherNumber: PURCHASE.list.identificationNumber };
  };
  const ausgang = (profil: string) => {
    doc = {
      id: ausgangId,
      voucherStatus: "open",
      voucherNumber: "RE0042",
      voucherDate: "2025-03-10T00:00:00.000+01:00",
      address: { name: "Muster GmbH" },
      totalPrice: { currency: "EUR", totalNetAmount: 100, totalGrossAmount: 119, totalTaxAmount: 19 },
      taxAmounts: [{ taxRatePercentage: 19, taxAmount: 19, netAmount: 100 }],
      taxConditions: { taxType: "net" },
      electronicDocumentProfile: profil,
    };
    item = { id: ausgangId, voucherType: "invoice", voucherStatus: "open", voucherNumber: "RE0042" };
  };
  const komplett = (file: string, accept: string) => (accept === "application/pdf" ? pdf(file) : xml(file));
  const ohneAnsicht = (file: string, accept: string) => (accept === "application/pdf" ? json({}, 500) : xml(file));

  beforeAll(async () => {
    sql = await setupTestDb();
    lex = await import("./lexoffice.ts");
    archive = await import("./index.ts");
    quelle = await import("@haben/import");
    lex.setLexofficeClientFactory((o) => new quelle.LexofficeClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
  }, 60_000);
  beforeEach(async () => {
    await sql?.end();
    sql = await setupTestDb();
    asked = [];
    await lex.saveApiKey(actor, "schluessel-1234567890-abcdefghij");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  it.each([
    ["zwei XML ohne Ansicht", ohneAnsicht],
    ["ein XML ohne Ansicht neben einem fehlenden Anhang", (file: string, accept: string) => (file === "b" ? json({}, 500) : ohneAnsicht(file, accept))],
  ])("%s: weitere Läufe schreiben keine neuen Stände", async (_fall, antwort) => {
    await eingang(["a", "b"]);
    answer = antwort;
    const erster = await api();
    await api();
    expect(await api()).toEqual(erster);
  });

  it("die API öffnet einen Beleg nicht wieder, dessen fehlende Ansicht aus der Sicherung kam", async () => {
    await eingang(["a"]);
    answer = ohneAnsicht;
    await api();
    expect((await web([PDF_DATEI, XML_DATEI])).status).toBe("vollstaendig");
    expect((await api()).status).toBe("vollstaendig");
  });

  it("behält das XML einer XRechnung, auch wenn ihr PDF nicht kommt, und nennt den Fehler", async () => {
    ausgang("XRechnung");
    answer = () => json({}, 406);
    expect((await api()).status).toBe("anhang_fehlt");
    answer = (file, accept) => (accept === "application/xml" ? xml(file) : json({}, 500));
    expect((await api()).rollen).toEqual(["xml"]);
    expect((await lex.latestImport())!.progress).toMatchObject({ files: 1, failed: [{ number: "RE0042" }] });
    answer = (file, accept) => (accept === "application/xml" ? xml(file) : pdf(file));
    expect((await api()).rollen.toSorted()).toEqual(["pdf", "xml"]);
  });

  it("lässt das Nachreichen von Hand zu, auch wenn die API danach scheitert", async () => {
    await eingang(["a"]);
    expect(await web([PDF_DATEI])).toMatchObject({ status: "anhang_fehlt", canAttachXml: true });
    answer = () => json({}, 500);
    expect(await api()).toMatchObject({ status: "anhang_fehlt", canAttachXml: true });
    answer = (file, accept) => (accept === "application/pdf" ? pdf(file) : xml(file));
    expect(await api()).toMatchObject({ status: "vollstaendig", canAttachXml: false });
  });

  it("fragt nach dem XML auch die übrigen Anhänge, wenn einer nicht kommt", async () => {
    await eingang(["x", "a"]);
    await web([PDF_DATEI]);
    answer = (file, accept) => (file === "x" ? json({}, 500) : komplett(file, accept));
    expect(await api()).toMatchObject({ status: "vollstaendig", canAttachXml: false });
  });

  it("fragt nicht weiter, wenn das fehlende XML als Anhang ankam", async () => {
    await eingang(["a"]);
    await web([]);
    answer = komplett;
    const fertig = await api();
    expect(fertig.status).toBe("vollstaendig");
    doc = { ...doc, voucherNumber: "GEÄNDERT" };
    expect(await api()).toEqual(fertig);
    expect((await lex.latestImport())!.progress).toMatchObject({ skipped: 1, failed: [] });
  });

  it("holt eine fehlende Ansicht auch nach, wenn eine Sicherung den Beleg inzwischen vervollständigt hat", async () => {
    await eingang(["a", "c"]);
    answer = (file, accept) => (file === "c" ? pdf(file) : ohneAnsicht(file, accept));
    await api();
    expect((await web([{ ...PDF_DATEI, text: pdfText("c") }, XML_DATEI])).status).toBe("vollstaendig");
    answer = (file, accept) => (file === "c" ? pdf(file) : komplett(file, accept));
    expect((await api()).rollen).toHaveLength(3);
  });

  it("die API öffnet einen Beleg nicht wieder, dessen einzige Datei aus der Sicherung kam", async () => {
    await eingang(["a"]);
    answer = () => json({}, 500);
    await api();
    const fertig = await web([PDF_DATEI, XML_DATEI]);
    expect(fertig.status).toBe("vollstaendig");
    expect(await api()).toEqual(fertig);
  });

  it("meldet einen vollständigen Beleg nicht als geändert, nur weil ihm eine Ansicht fehlt", async () => {
    await eingang(["a"]);
    answer = ohneAnsicht;
    await api();
    await web([PDF_DATEI, XML_DATEI]);
    doc = { ...doc, voucherNumber: "GEÄNDERT" };
    answer = komplett;
    await api();
    expect((await lex.latestImport())!.progress.failed).toEqual([]);
  });

  it("nennt einen weiter fehlenden Anhang wieder, wenn ein anderer dazukommt", async () => {
    await eingang(["a", "b"]);
    answer = (file) => (file === "b" ? json({}, 500) : pdf(file));
    await api();
    await web([PDF_DATEI]);
    doc = { ...doc, files: ["a", "b", "c"] };
    expect((await api()).status).toBe("abruf_fehlgeschlagen");
  });

  it("die API öffnet einen Beleg nicht wieder, wenn sie dasselbe XML ohne seine Ansicht liefert", async () => {
    await eingang(["a"]);
    answer = () => json({}, 500);
    await api();
    const fertig = await web([PDF_DATEI, XML_DATEI]);
    answer = ohneAnsicht;
    expect(await api()).toEqual(fertig);
  });

  it("vermerkt eine fehlende Ansicht neu, wenn der frühere Vermerk schon erledigt war", async () => {
    await eingang(["a", "b"]);
    answer = (file) => (file === "b" ? json({}, 500) : pdf(file));
    await api();
    await web([PDF_DATEI]);
    answer = (file, accept) => (file === "a" ? pdf(file) : ohneAnsicht(file, accept));
    expect((await api()).status).toBe("abruf_fehlgeschlagen");
    answer = (file, accept) => (file === "a" ? pdf(file) : komplett(file, accept));
    expect(await api()).toMatchObject({ status: "vollstaendig", rollen: ["anhang", "anhang", "anhang"] });
  });

  it("nennt eine Rechnung ohne Profil XRechnung nicht vollständig, wenn nur ihr XML kommt und das PDF scheitert", async () => {
    ausgang("EN16931");
    answer = () => json({}, 406);
    await api();
    answer = (file, accept) => (accept === "application/xml" ? xml(file) : json({}, 500));
    expect((await api()).status).toBe("ohne_datei");
  });

  it("fragt die API nicht nach Dateien, die aus der Sicherung kamen", async () => {
    await eingang(["a"]);
    answer = () => json({}, 500);
    await api();
    await web([PDF_DATEI]);
    await sql`update lexoffice_imports set progress = progress - 'xmlGefragt'`;
    answer = (file, accept) => (accept === "application/xml" ? json({}, 404) : pdf(file));
    await api();
    expect(asked.filter((file) => file.includes("dateien"))).toEqual([]);
  });

  /** Ein ungeprüfter Beleg, den ein zweiter Lauf als gebuchte Fassung ablöst (#4516); nach dem XML hat dafür noch niemand gefragt */
  const abgeloest = async (zweiter: typeof answer) => {
    await eingang(["a"]);
    doc = { ...doc, voucherStatus: "unchecked", electronicDocumentProfile: "XRechnung" };
    item = { ...item, voucherStatus: "unchecked" };
    answer = (file, accept) => (accept === "application/xml" ? json({}, 404) : pdf(file));
    await api();
    await sql`update lexoffice_imports set progress = progress - 'xmlGefragt'`;
    const [alt] = await sql`select id from lexoffice_vouchers`;
    // Der jüngste Stand nennt keine Lücke; ein Lauf würde das fehlende XML sonst nicht neu vermerken
    await sql`insert into legacy_file_states (voucher_id, state, role, source_file_id, message, created_by, created_at)
      values (${alt!.id}, 'nachgeladen', 'anhang', 'a', 'Test', ${actor}, clock_timestamp())`;
    const vorher = (await archive.legacyVoucherDetail(alt!.id))!;
    doc = { ...doc, voucherStatus: "open" };
    item = { ...item, voucherStatus: "open" };
    answer = zweiter;
    await lex.startImport(actor, { wait: true });
    const [neu] = await sql`select id from lexoffice_vouchers where replaces_id = ${alt!.id}`;
    return { altId: alt!.id as string, vorher, alt: (await archive.legacyVoucherDetail(alt!.id))!, neu: (await archive.legacyVoucherDetail(neu!.id))! };
  };

  it("hängt ein XML nur an die gebuchte Fassung, nicht an die abgelöste ungeprüfte", async () => {
    const { vorher, alt, neu } = await abgeloest(komplett);
    expect(neu.files.map((f) => f.mimeType).toSorted()).toEqual(["application/pdf", "application/xml"]);
    expect(neu.fileState.status).toBe("vollstaendig");
    expect(alt.files).toEqual(vorher.files);
    expect(alt.fileState.history).toEqual(vorher.fileState.history);
  });

  it("nennt fehlendes XML nur an der gebuchten Fassung und nimmt es nur dort an", async () => {
    const { altId, vorher, alt, neu } = await abgeloest((file, accept) => (accept === "application/xml" ? json({}, 404) : pdf(file)));
    expect(neu.fileState).toMatchObject({ status: "anhang_fehlt", canAttachXml: true });
    expect(alt.fileState.history).toEqual(vorher.fileState.history);
    expect(alt.fileState.canAttachXml).toBe(false);
    const bytes = encode(UBL.replace(/(<cbc:ID>)[^<]*/, `$1${alt.voucher.number}`));
    await expect(archive.attachLexofficeXml(actor, altId, { filename: "r.xml", bytes })).rejects.toThrow("abgelöst");
    await archive.attachLexofficeXml(actor, neu.voucher.id, { filename: "r.xml", bytes });
    expect((await archive.legacyVoucherDetail(neu.voucher.id))!.fileState).toMatchObject({ status: "vollstaendig", canAttachXml: false });
  });

  /** Bucht den ungeprüften Beleg über eine Sicherung, ohne Angabe nur mit dem PDF; Ergebnis ist die gebuchte Fassung */
  const gebucht = async (nummer?: string, dateien: Datei[] = [PDF_DATEI]) => {
    const list = { ...PURCHASE.list, ...(nummer ? { identificationNumber: nummer } : {}) };
    const details = { ...PURCHASE.details, ...(nummer ? { identificationNumber: nummer } : {}) };
    await lex.startWebImport(actor, sicherung(dateien, { ...PURCHASE, list, details }), { wait: true });
    const [neu] = await sql`select id from lexoffice_vouchers where replaces_id is not null`;
    const { files, voucher } = (await archive.legacyVoucherDetail(neu!.id))!;
    return { nummer: voucher.number, rollen: files.map((f) => `${f.role} ${f.mimeType}`).toSorted() };
  };
  const ungeprueft = async (antwort: typeof answer) => {
    await eingang(["a"]);
    doc = { ...doc, voucherStatus: "unchecked" };
    item = { ...item, voucherStatus: "unchecked" };
    answer = antwort;
    await api();
  };
  const ohneXml = (file: string, accept: string) => (accept === "application/xml" ? json({}, 404) : pdf(file));
  const reicheNach = async () => {
    const [alt] = await sql`select id, number from lexoffice_vouchers`;
    const text = UBL.replace(/(<cbc:ID>)[^<]*/, `$1${alt!.number}`);
    await archive.attachLexofficeXml(actor, alt!.id, { filename: "r.xml", bytes: encode(text) });
    return text;
  };

  it("nimmt ein von Hand nachgereichtes XML in die gebuchte Fassung mit", async () => {
    await ungeprueft(ohneXml);
    await reicheNach();
    expect((await gebucht()).rollen).toEqual(["anhang application/pdf", "xml application/xml"]);
  });

  it("nimmt ein nachgereichtes XML nicht mit, wenn der gebuchte Beleg eine andere Nummer hat", async () => {
    await ungeprueft(ohneXml);
    await reicheNach();
    expect(await gebucht("ANDERE-1")).toEqual({ nummer: "ANDERE-1", rollen: ["anhang application/pdf"] });
  });

  it("nimmt das XML der API mit, wenn die Sicherung zur gebuchten Fassung keins enthält", async () => {
    await ungeprueft(komplett);
    expect((await gebucht()).rollen).toEqual(["anhang application/pdf", "anhang application/xml"]);
  });

  it("lässt die API das XML nachladen, das in der Sicherung zur gebuchten Fassung fehlt", async () => {
    await ungeprueft(komplett);
    await gebucht(undefined, [PDF_DATEI, { ...XML_DATEI, fehlt: true }]);
    await eingang(["a"]);
    await lex.startImport(actor, { wait: true });
    const [neu] = await sql`select id from lexoffice_vouchers where replaces_id is not null`;
    const { files, fileState } = (await archive.legacyVoucherDetail(neu!.id))!;
    expect(fileState.status).toBe("vollstaendig");
    expect(files.map((f) => f.mimeType).toSorted()).toEqual(["application/pdf", "application/xml"]);
  });

  it("legt die gebuchte Fassung auch an, wenn sie das nachgereichte XML ohne passenden Dateityp mitbringt", async () => {
    await ungeprueft(ohneXml);
    const text = await reicheNach();
    const gleich = { name: "2-b.xml", role: "xml", text, mimeType: "application/octet-stream" };
    expect((await gebucht(undefined, [PDF_DATEI, gleich])).rollen).toHaveLength(2);
  });
});
