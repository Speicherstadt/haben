import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

// Die KI liest nichts aus: Die Belege füllt der Test wie die Oberfläche
vi.mock("../belege/extraction.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../belege/extraction.ts")>()),
  extractionAvailable: () => false,
}));

/** Kleinste Datei, die Haben als JPEG erkennt; das letzte Byte macht jede Datei einzigartig */
const jpeg = (marker: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 7, 3, 9, marker]);

/*
 * Belege ändern und buchen über die REST-API (#439): eigene Rechte, Version unter der Zeilensperre, dieselbe Buchung wie
 * „Buchen“ in Haben, eine Buchung auch bei Wiederholung und gleichzeitigen Aufrufen, das Token als Akteur. Erfundene
 * Lieferanten und Beträge.
 */
describe.skipIf(!testDatabaseUrl)("REST-API: Belege ändern und buchen (#439, Postgres)", () => {
  let api: typeof import("./index.ts");
  let apiDocuments: typeof import("./documents.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let belege: typeof import("../belege/index.ts");
  let schemas: typeof import("./belege-bearbeiten-schemas.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let marker = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    apiDocuments = await import("./documents.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    belege = await import("../belege/index.ts");
    schemas = await import("./belege-bearbeiten-schemas.ts");
  }, 30_000);

  afterAll(async () => {
    await apiDocuments?.drainDocumentBackgroundForTests();
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate mcp_calls, mcp_tokens, allocations, bank_transactions, bank_imports, bank_accounts, cost_centers, assets, journal_lines,
      journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, gbr_shares, gbr_partners, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen})`;
  }

  beforeEach(async () => {
    await apiDocuments.drainDocumentBackgroundForTests();
    mcpServer.resetRateLimitForTests();
    await firma("SKR03", "ist");
  });

  type Scope = import("../mcp/index.ts").TokenScope;
  type Json = Record<string, unknown> & { error?: { code: string; message: string; issues?: { path: string; message: string }[] } };

  async function token(scopes: Scope[]) {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name: "Buchungsagent", days: 30, scopes }, new Date(), actor)).token;
  }

  async function send(t: string, method: string, path: string, body?: unknown) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${t}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const text = await response.text();
    return { status: response.status, json: text ? (JSON.parse(text) as Json) : null };
  }

  type Eingabe = Parameters<typeof mitKontierung>[0];

  /** Ein Beleg, wie ihn die Oberfläche gespeichert hat: Software für 100,00 € netto, 19 % */
  async function beleg(felder: Partial<Eingabe> = {}) {
    marker++;
    const { id } = await belege.uploadDocument(actor, { bytes: jpeg(marker), filename: `beleg-${marker}.jpg` });
    await belege.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Beispiel Hosting GmbH",
        supplierUstId: "",
        invoiceNumber: `R-${marker}`,
        documentDate: "2026-09-15",
        dueDate: null,
        category: "software",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
        ...felder,
      } as Eingabe),
    );
    return id;
  }

  const version = async (t: string, id: string) => (await send(t, "GET", `/belege/${id}`)).json!.version as string;

  const journal = async (id: string) =>
    (
      await sql`select l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_type = 'document' and e.source_id = ${id} order by l.account, l.debit, l.credit`
    ).map((row) => [row.account, Number(row.debit), Number(row.credit)]);

  type Zeile = (string | number)[];
  const sortiert = (zeilen: Zeile[]) => [...zeilen].map(String).sort();

  const positionen = async (id: string) =>
    (
      await sql`select category, description, tax_rate, net, tax, parent_id is not null as anteil from document_splits
        where document_id = ${id} order by position`
    ).map((row) => ({ ...row }));
  const betraege = async (id: string) =>
    (await sql`select tax_rate, net, tax, vorsteuer_anteil from document_amounts where document_id = ${id} order by tax_rate desc`).map((row) => ({ ...row }));

  describe("Rechte", () => {
    it("Lesen und Hochladen ändern und buchen nicht; ändern bucht nicht, buchen ändert nicht", async () => {
      const id = await beleg();
      const lesen = await token(["belege:lesen"]);
      const anlegen = await token(["belege:anlegen"]);
      const bearbeiten = await token(["belege:bearbeiten"]);
      const buchen = await token(["belege:buchen"]);
      const v = await version(lesen, id);
      for (const t of [lesen, anlegen]) {
        expect((await send(t, "PATCH", `/belege/${id}`, { version: v, note: "x" })).status).toBe(403);
        expect((await send(t, "POST", `/belege/${id}/buchen`, { version: v })).status).toBe(403);
      }
      expect((await send(bearbeiten, "POST", `/belege/${id}/buchen`, { version: v })).status).toBe(403);
      const forbidden = await send(buchen, "PATCH", `/belege/${id}`, { version: v, note: "x" });
      expect(forbidden.status).toBe(403);
      expect(forbidden.json!.error!.message).toContain("belege:bearbeiten");
      // Beide schließen das Lesen ein
      expect((await send(bearbeiten, "GET", `/belege/${id}`)).status).toBe(200);
      expect((await send(buchen, "GET", `/belege/${id}/buchungsvorschau`)).status).toBe(200);
      // Die Vorschau mit Konten und Dubletten nur für das Programm, das bucht
      for (const t of [lesen, anlegen, bearbeiten]) expect((await send(t, "GET", `/belege/${id}/buchungsvorschau`)).status).toBe(403);
      expect(await journal(id)).toEqual([]);
    });
  });

  describe("Ändern", () => {
    it("ändert die genannten Felder wie das Speichern in Haben, mit neuer Version und dem Token als Akteur", async () => {
      const id = await beleg();
      const t = await token(["belege:bearbeiten"]);
      const v = await version(t, id);
      const geaendert = await send(t, "PATCH", `/belege/${id}`, {
        version: v,
        supplierName: "Beispiel Rechenzentrum AG",
        invoiceNumber: "RZ-2026-11",
        documentDate: "2026-11-30",
        dueDate: "2026-12-14",
        serviceFrom: "2026-11-01",
        serviceTo: "2026-11-30",
        note: "Vom Agenten geprüft",
        statedGross: 12_970,
        lines: [
          { category: "software", description: "Server", taxRate: 1900, net: 10_000 },
          { category: "buero", description: "Papier", taxRate: 700, net: 1_000 },
        ],
        amounts: [{ taxRate: 1900, vorsteuerAnteil: 5_000 }],
      });
      expect(geaendert.status).toBe(200);
      expect(geaendert.json).toMatchObject({
        supplierName: "Beispiel Rechenzentrum AG",
        invoiceNumber: "RZ-2026-11",
        documentDate: "2026-11-30",
        serviceFrom: "2026-11-01",
        serviceTo: "2026-11-30",
        statedGross: 12_970,
        gross: 12_970,
      });
      expect(geaendert.json!.version).not.toBe(v);
      expect(await betraege(id)).toEqual([
        { tax_rate: 1900, net: 10_000, tax: 1_900, vorsteuer_anteil: 5_000 },
        { tax_rate: 700, net: 1_000, tax: 70, vorsteuer_anteil: null },
      ]);
      const tokenId = (await mcp.listMcpTokens())[0]!.id;
      const [audit] = await sql`select actor from audit_log where table_name = 'documents' and action = 'UPDATE' order by seq desc limit 1`;
      expect(audit!.actor).toBe(`api:${tokenId}:Buchungsagent`);
      expect((await mcp.recentMcpCalls()).map((c) => c.tool)).toContain("PATCH /belege/{id}");
    });

    it("lässt ohne lines Positionen und Beträge, wie sie sind, auch eine Steuer aus dem Brutto und eine Entnahme", async () => {
      const id = await beleg({
        amounts: [{ taxRate: 1900, net: 4_178, tax: 794 }],
        positions: [
          { category: "telefon", taxRate: 1900, net: 839, rundungscent: 0 },
          { category: "telefon", taxRate: 1900, net: 839, rundungscent: 1 },
          { category: "internet", taxRate: 1900, net: 2_000 },
          { category: "privatentnahme", taxRate: 1900, net: 500, tax: 95, parentId: 3 },
        ],
      } as Partial<Eingabe>);
      const vorher = { positionen: await positionen(id), betraege: await betraege(id) };
      const t = await token(["belege:bearbeiten"]);
      const geaendert = await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), note: "geprüft", dueDate: "2026-10-01" });
      expect(geaendert.status).toBe(200);
      expect(geaendert.json).toMatchObject({ note: "geprüft", dueDate: "2026-10-01" });
      expect({ positionen: await positionen(id), betraege: await betraege(id) }).toEqual(vorher);
    });

    it("lehnt eine alte Version, einen gebuchten oder auslesenden Beleg mit 409 ab und ändert nichts", async () => {
      const id = await beleg();
      const t = await token(["belege:bearbeiten"]);
      const alt = await version(t, id);
      await belege.updateDocument(
        actor,
        id,
        mitKontierung({
          supplierName: "In Haben geändert",
          supplierUstId: "",
          invoiceNumber: "R-H",
          documentDate: "2026-09-15",
          dueDate: null,
          category: "software",
          payment: "bank",
          note: "",
          amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
        }),
      );
      const veraltet = await send(t, "PATCH", `/belege/${id}`, { version: alt, note: "zu spät" });
      expect(veraltet.status).toBe(409);
      expect(veraltet.json!.error!.code).toBe("conflict");
      expect(veraltet.json!.error!.message).not.toContain(await version(t, id));
      expect((await sql`select note from documents where id = ${id}`)[0]!.note).toBe("");

      const neu = await version(t, id);
      await sql`update documents set extraction_status = 'laeuft', extraction_queue_position = 1 where id = ${id}`;
      expect((await send(t, "PATCH", `/belege/${id}`, { version: neu, note: "x" })).status).toBe(409);
      await sql`update documents set extraction_status = 'fertig', extraction_queue_position = null where id = ${id}`;

      await belege.bookDocument(actor, id);
      expect((await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), note: "x" })).status).toBe(409);
      expect((await send(t, "PATCH", `/belege/${id}`, { note: "ohne Version" })).status).toBe(400);
    });

    it("bucht einen Beleg mit mehreren Anlagegütern und nennt jede entstandene Anlage (#1469)", async () => {
      const t = await token(["belege:bearbeiten", "belege:buchen"]);
      const id = await beleg();
      const automat = { name: "Automat", kind: "sonstiges", method: "linear", usefulLifeMonths: 60 };
      const leser = { name: "Akzeptor", kind: "sonstiges", method: "gwg", usefulLifeMonths: null };
      const zeile = (net: number, assetNumber: number) => ({ category: "anlage", taxRate: 1900, net, assetNumber });
      const geaendert = await send(t, "PATCH", `/belege/${id}`, {
        version: await version(t, id),
        asset: automat,
        furtherAssets: [leser],
        lines: [zeile(900_000, 1), zeile(20_000, 1), zeile(30_000, 2)],
      });
      expect(geaendert.status).toBe(200);
      expect(geaendert.json).toMatchObject({ asset: automat, furtherAssets: [leser], issues: [], assetId: null, assetIds: [] });
      expect((geaendert.json!.lines as { assetNumber: number }[]).map((l) => l.assetNumber)).toEqual([1, 1, 2]);

      // Ohne lines und furtherAssets bleibt die Zuordnung, wie sie gespeichert ist
      const notiz = await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), note: "Sammelrechnung" });
      expect(notiz.json).toMatchObject({ furtherAssets: [leser], issues: [] });

      const gebucht = await send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id) });
      expect(gebucht.status).toBe(200);
      const zeilen = await sql`select id, name, cost from assets where document_id = ${id} order by cost desc`;
      expect(zeilen.map((a) => [a.name, a.cost])).toEqual([
        ["Automat", 920_000],
        ["Akzeptor", 30_000],
      ]);
      // Die Reihenfolge ist die von asset und furtherAssets, nicht die der Namen
      expect(gebucht.json).toMatchObject({ assetId: zeilen[0]!.id, assetIds: zeilen.map((a) => a.id) });
    });

    it("lehnt mit 422 ab, was nur das Formular in Haben kann, und rollt eine Änderung der Kontierung ohne lines zurück", async () => {
      const t = await token(["belege:bearbeiten"]);
      const fremd = await beleg();
      await sql`update documents set currency = 'USD' where id = ${fremd}`;
      const abgelehnt = await send(t, "PATCH", `/belege/${fremd}`, { version: await version(t, fremd), note: "x" });
      expect(abgelehnt.status).toBe(422);
      expect(abgelehnt.json!.error!.message).toContain("Fremdwährung");

      // Steuer laut Rechnung 19,05 €; bei § 13b rechnete Haben 19,00 € aus dem Netto, das ginge nur mit lines
      const id = await beleg({ amounts: [{ taxRate: 1900, net: 10_000, tax: 1_905 }] });
      const vorher = await betraege(id);
      const steuerwechsel = await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), reverseCharge: "eu", note: "Steuer selbst" });
      expect(steuerwechsel.status).toBe(422);
      expect(steuerwechsel.json!.error!.issues!.map((i) => i.path)).toEqual(["lines", "amounts"]);
      expect(await betraege(id)).toEqual(vorher);
      expect((await sql`select note, reverse_charge from documents where id = ${id}`)[0]).toMatchObject({ note: "", reverse_charge: null });

      const [kostenstelle] = await sql`insert into cost_centers (dimension, code, name, created_by) values ('kost1', 'P1', 'Projekt', 'test') returning id`;
      await sql`update document_splits set kost1_id = ${kostenstelle!.id} where document_id = ${id}`;
      const mitKostenstelle = await send(t, "PATCH", `/belege/${id}`, {
        version: await version(t, id),
        lines: [{ category: "software", taxRate: 1900, net: 9_000 }],
      });
      expect(mitKostenstelle.status).toBe(422);
      expect(mitKostenstelle.json!.error!.issues!.map((i) => i.path)).toEqual(["lines"]);
      // Ohne lines bleibt die Kostenstelle, und das Speichern geht
      const ohneLines = await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), note: "mit Kostenstelle" });
      expect(ohneLines.status).toBe(200);
      expect((await sql`select kost1_id from document_splits where document_id = ${id}`)[0]!.kost1_id).toBe(kostenstelle!.id);
    });
  });

  describe("Ändern wie das Formular", () => {
    it("ein anderer Lieferantenname löst die Verknüpfung zum Kontakt wie im Formular", async () => {
      const [kontakt] = await sql`insert into contacts (name, is_supplier, is_customer) values ('Beispiel Hosting GmbH', true, false) returning id`;
      const id = await beleg({ supplierContactId: kontakt!.id } as Partial<Eingabe>);
      const t = await token(["belege:bearbeiten"]);
      const antwort = await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), supplierName: "Ganz Andere AG" });
      expect(antwort.status).toBe(200);
      expect(antwort.json).toMatchObject({ supplierName: "Ganz Andere AG", supplierContactId: null });
    });

    it("nennt einen unbekannten Lieferantenkontakt als Feld in issues und speichert nichts", async () => {
      const id = await beleg();
      const t = await token(["belege:bearbeiten"]);
      const v = await version(t, id);
      const antwort = await send(t, "PATCH", `/belege/${id}`, { version: v, supplierContactId: "00000000-0000-4000-8000-000000000000", note: "x" });
      expect(antwort.status).toBe(422);
      expect(antwort.json!.error!.issues).toEqual([{ path: "supplierContactId", message: "Lieferant nicht gefunden." }]);
      expect(await version(t, id)).toBe(v);
    });

    it("setzt ohne lines die Steuer laut Rechnung und behält den Anteil des Satzes", async () => {
      const id = await beleg({ amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900, vorsteuerAnteil: 6_000 }] } as Partial<Eingabe>);
      const t = await token(["belege:bearbeiten"]);
      const antwort = await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), amounts: [{ taxRate: 1900, tax: 1_905 }] });
      expect(antwort.status).toBe(200);
      expect(await betraege(id)).toEqual([{ tax_rate: 1900, net: 10_000, tax: 1_905, vorsteuer_anteil: 6_000 }]);
    });

    it("ändert keine Vorlagegrundlage und keinen Beleg mit bestätigtem Satz § 24", async () => {
      const t = await token(["belege:bearbeiten"]);
      const abgelegt = await beleg();
      await belege.ablegenDocument(actor, abgelegt);
      expect((await send(t, "PATCH", `/belege/${abgelegt}`, { version: await version(t, abgelegt), note: "x" })).status).toBe(422);
      const satz24 = await beleg();
      await sql`update documents set average_tax_rate_applies = true where id = ${satz24}`;
      expect((await send(t, "PATCH", `/belege/${satz24}`, { version: await version(t, satz24), note: "x" })).status).toBe(422);
    });

    it("ersetzt Positionen mit eigenem Konto oder Privatanteil mit Bezug nicht", async () => {
      const t = await token(["belege:bearbeiten"]);
      const id = await beleg({
        positions: [
          { category: "telefon", taxRate: 1900, net: 7_500 },
          { category: "privatentnahme", taxRate: 1900, net: 2_500, tax: 475, parentId: 1 },
        ],
      } as Partial<Eingabe>);
      const antwort = await send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), lines: [{ category: "telefon", taxRate: 1900, net: 10_000 }] });
      expect(antwort.status).toBe(422);
      expect((await positionen(id)).length).toBe(2);
    });

    it("behält „Bezahlt am“ (#3625), ändert es ausdrücklich und lässt es mit einem anderen Zahlweg fallen", async () => {
      const id = await beleg({ payment: "privat", paidAt: "2026-10-10" } as Partial<Eingabe>);
      const t = await token(["belege:bearbeiten"]);
      const patch = async (felder: object) => send(t, "PATCH", `/belege/${id}`, { version: await version(t, id), ...felder });
      expect((await patch({ note: "geprüft" })).json).toMatchObject({ note: "geprüft", paidAt: "2026-10-10" });
      expect((await patch({ paidAt: "2026-10-12" })).json).toMatchObject({ paidAt: "2026-10-12" });
      const zuFrueh = await patch({ paidAt: "2026-09-01" });
      expect(zuFrueh.status).toBe(422);
      expect(zuFrueh.json!.error!.issues).toEqual([{ path: "paidAt", message: expect.stringContaining("nicht vor dem Belegdatum") }]);
      expect((await patch({ payment: "bank" })).json).toMatchObject({ payment: "bank", paidAt: null });
    });

    it("setzt die Steuer laut Rechnung je Satz und verwirft nur gelesene Sätze ohne Position", async () => {
      const id = await beleg();
      const gelesen = { lautBeleg: { gesamt: null, steuer: { "1900": 1_905, "700": 70 } } };
      await sql`update documents set extraction = ${JSON.stringify(gelesen)}::jsonb where id = ${id}`;
      const t = await token(["belege:bearbeiten"]);
      const geaendert = await send(t, "PATCH", `/belege/${id}`, {
        version: await version(t, id),
        lines: [{ category: "software", description: "Lizenz", taxRate: 1900, net: 10_000 }],
        amounts: [{ taxRate: 1900, tax: 1_905 }],
        verworfeneSaetze: [1900, 700],
      });
      expect(geaendert.status).toBe(200);
      expect(await betraege(id)).toEqual([{ tax_rate: 1900, net: 10_000, tax: 1_905, vorsteuer_anteil: null }]);
      // 19 % hat eine Position: Die Steuer laut Beleg bleibt, wie im Formular; 7 % ohne Position ist verworfen
      const [{ extraction }] = (await sql`select extraction from documents where id = ${id}`) as unknown as [{ extraction: { lautBeleg: { steuer: object } } }];
      expect(Object.keys(extraction.lautBeleg.steuer)).toEqual(["1900"]);
    });

    it("lässt Häkchen fallen, die nach der Änderung nicht mehr gelten; ein ausdrücklich gesetztes prüft das Speichern", async () => {
      const t = await token(["belege:bearbeiten"]);
      const gutschrift = await beleg({ amounts: [{ taxRate: 1900, net: -10_000, tax: -1_900 }], erstattetBezahltes: true } as Partial<Eingabe>);
      const privat = await send(t, "PATCH", `/belege/${gutschrift}`, { version: await version(t, gutschrift), payment: "privat" });
      expect(privat.status).toBe(200);
      expect(privat.json).toMatchObject({ payment: "privat", erstattetBezahltes: false });

      const teilleistungen = await beleg({
        reverseCharge: "eu",
        supplierUstId: "ATU12345675",
        serviceFrom: "2026-07-01",
        serviceTo: "2026-09-30",
        teilleistungen13b: true,
      } as Partial<Eingabe>);
      const einMonat = await send(t, "PATCH", `/belege/${teilleistungen}`, { version: await version(t, teilleistungen), serviceFrom: "2026-09-01" });
      expect(einMonat.status).toBe(200);
      expect(einMonat.json).toMatchObject({ serviceFrom: "2026-09-01", teilleistungen13b: false });

      const positiv = await beleg();
      const ausdruecklich = await send(t, "PATCH", `/belege/${positiv}`, { version: await version(t, positiv), erstattetBezahltes: true });
      expect(ausdruecklich.status).toBe(422);
      expect(ausdruecklich.json!.error!.message).toContain("Gutschrift");
    });
  });

  describe("Buchen", () => {
    for (const [kontenrahmen, versteuerung] of [
      ["SKR03", "ist"],
      ["SKR04", "soll"],
    ] as const) {
      it(`bucht dieselben Zeilen wie „Buchen“ in Haben und sperrt den Beleg (${kontenrahmen}, ${versteuerung})`, async () => {
        await firma(kontenrahmen, versteuerung);
        const inHaben = await beleg();
        const perApi = await beleg();
        await belege.bookDocument(actor, inHaben);
        const t = await token(["belege:buchen"]);

        const vorschau = await send(t, "GET", `/belege/${perApi}/buchungsvorschau`);
        expect(vorschau.status).toBe(200);
        expect(schemas.documentBookingPreviewSchema.parse(vorschau.json)).toMatchObject({ problem: null, chartOfAccounts: kontenrahmen, duplicates: [] });
        const vorgeschlagen = (vorschau.json!.entries as { lines: { account: string; debit: number; credit: number }[] }[]).flatMap((e) =>
          e.lines.map((l) => [l.account, l.debit, l.credit]),
        );
        const gebucht = await send(t, "POST", `/belege/${perApi}/buchen`, { version: vorschau.json!.version });
        expect(gebucht.status).toBe(200);
        expect(schemas.documentBookedSchema.parse(gebucht.json)).toMatchObject({ bookedNow: true, status: "gebucht", booked: true });
        // Die Vorschau zeigt, was gebucht wird
        expect(sortiert(await journal(perApi))).toEqual(sortiert(vorgeschlagen));
        expect(await journal(perApi)).toEqual(await journal(inHaben));
        expect((await sql`select locked_at from documents where id = ${perApi}`)[0]!.locked_at).not.toBeNull();
      }, 30_000);
    }

    it("zeigt in der Vorschau die getrennte Zahlung am Tag von „Bezahlt am“, wie sie gebucht wird (#3625)", async () => {
      const id = await beleg({ payment: "privat", paidAt: "2026-10-10" } as Partial<Eingabe>);
      const t = await token(["belege:buchen"]);
      const vorschau = await send(t, "GET", `/belege/${id}/buchungsvorschau`);
      const entries = vorschau.json!.entries as { date: string; type: string; lines: { account: string; debit: number; credit: number }[] }[];
      expect(entries.map((e) => [e.date, e.type])).toEqual([
        ["2026-09-15", "document"],
        ["2026-10-10", "payment"],
      ]);
      expect((await send(t, "POST", `/belege/${id}/buchen`, { version: vorschau.json!.version })).json).toMatchObject({ bookedNow: true });
      const gebucht = await sql`select e.date::text as date, l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id`;
      const zeilen = entries.flatMap((e) => e.lines.map((l) => [e.date, l.account, l.debit, l.credit]));
      expect(sortiert(gebucht.map((z) => [z.date, z.account, Number(z.debit), Number(z.credit)]))).toEqual(sortiert(zeilen));
    });

    it("bucht nicht, solange ein gelesener Satz laut Beleg keine Position hat", async () => {
      const id = await beleg();
      await sql`update documents set extraction = ${JSON.stringify({ lautBeleg: { gesamt: null, steuer: { "1900": 1_900, "700": 70 } } })}::jsonb where id = ${id}`;
      const t = await token(["belege:buchen"]);
      const antwort = await send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id) });
      expect(antwort.status).toBe(422);
      expect(antwort.json!.error!.issues).toEqual([{ path: "verworfeneSaetze", message: expect.stringMatching(/^7\s%/) }]);
      expect(await journal(id)).toEqual([]);
    });

    it("bucht keinen Beleg, der gerade ausgelesen wird", async () => {
      const id = await beleg();
      const t = await token(["belege:buchen"]);
      await sql`update documents set extraction_status = 'laeuft', extraction_queue_position = 1 where id = ${id}`;
      const antwort = await send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id) });
      expect(antwort.status).toBe(409);
      expect(await journal(id)).toEqual([]);
    });

    it("bucht und ändert keine Abrechnung über einen Zeitraum", async () => {
      const id = await beleg();
      await sql`update documents set abrechnung = ${JSON.stringify({ aufwand: 11_900, zahlungen: [], saldo: 11_900, kostensumme: 11_900, betrag: 11_900 })}::jsonb where id = ${id}`;
      const t = await token(["belege:buchen", "belege:bearbeiten"]);
      const v = await version(t, id);
      expect((await send(t, "PATCH", `/belege/${id}`, { version: v, note: "x" })).status).toBe(422);
      expect((await send(t, "POST", `/belege/${id}/buchen`, { version: v })).status).toBe(422);
      expect(await journal(id)).toEqual([]);
    });

    it("nennt, was fehlt, je Feld in issues und bucht nichts", async () => {
      const t = await token(["belege:buchen"]);
      const ohneKategorie = await beleg({ category: null });
      const fehlt = await send(t, "POST", `/belege/${ohneKategorie}/buchen`, { version: await version(t, ohneKategorie) });
      expect(fehlt.status).toBe(422);
      expect(fehlt.json!.error!.issues).toContainEqual({ path: "lines", message: "Kategorie fehlt" });

      const mitRest = await beleg({ statedGross: 12_000 } as Partial<Eingabe>);
      expect((await send(t, "GET", `/belege/${mitRest}/buchungsvorschau`)).json).toMatchObject({
        problem: expect.stringContaining("noch nicht verteilt"),
        entries: [],
      });
      const rest = await send(t, "POST", `/belege/${mitRest}/buchen`, { version: await version(t, mitRest) });
      expect(rest.status).toBe(422);
      expect(rest.json!.error!.issues).toEqual([{ path: "statedGross", message: expect.stringContaining("noch nicht verteilt") }]);
      expect(await journal(ohneKategorie)).toEqual([]);
      expect(await journal(mitRest)).toEqual([]);
    });

    it("bucht bei Wiederholung und gleichzeitigen Aufrufen genau einmal", async () => {
      const id = await beleg();
      const t = await token(["belege:buchen"]);
      const v = await version(t, id);
      const [a, b] = await Promise.all([send(t, "POST", `/belege/${id}/buchen`, { version: v }), send(t, "POST", `/belege/${id}/buchen`, { version: v })]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect([a.json!.bookedNow, b.json!.bookedNow].sort()).toEqual([false, true]);
      const wieder = await send(t, "POST", `/belege/${id}/buchen`, { version: v });
      expect(wieder.json).toMatchObject({ bookedNow: false, status: "gebucht" });
      // Auch mit der Version nach dem Buchen: schon gebucht, nichts Neues
      expect((await send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id) })).json).toMatchObject({ bookedNow: false });
      expect((await sql`select count(*)::int as n from journal_entries where source_type = 'document' and source_id = ${id}`)[0]!.n).toBe(1);
    });

    it("lehnt nach einer Änderung in Haben mit 409 ab; das Protokoll nennt die freigegebene Version", async () => {
      const id = await beleg();
      const t = await token(["belege:buchen"]);
      const alt = await version(t, id);
      await belege.updateDocument(
        actor,
        id,
        mitKontierung({
          supplierName: "Beispiel Hosting GmbH",
          supplierUstId: "",
          invoiceNumber: "R-geaendert",
          documentDate: "2026-09-15",
          dueDate: null,
          category: "software",
          payment: "bank",
          note: "",
          amounts: [{ taxRate: 1900, net: 20_000, tax: 3_800 }],
        }),
      );
      expect((await send(t, "POST", `/belege/${id}/buchen`, { version: alt })).status).toBe(409);
      expect(await journal(id)).toEqual([]);

      const freigegeben = await version(t, id);
      expect((await send(t, "POST", `/belege/${id}/buchen`, { version: freigegeben })).status).toBe(200);
      const tokenId = (await mcp.listMcpTokens())[0]!.id;
      const [audit] = await sql`select actor, (old_value->>'updated_at')::timestamptz = ${freigegeben}::timestamptz as version_passt
        from audit_log where table_name = 'documents' and row_id = ${id} and action = 'UPDATE' and new_value->>'status' = 'gebucht'`;
      expect(audit).toMatchObject({ actor: `api:${tokenId}:Buchungsagent`, version_passt: true });
    });

    it("lehnt eine Vorlagegrundlage mit ihrem Grund ab, nicht mit Hinweisen zu Beträgen", async () => {
      const id = await beleg({ statedGross: 12_000 } as Partial<Eingabe>);
      await belege.ablegenDocument(actor, id);
      const t = await token(["belege:buchen"]);
      const abgelehnt = await send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id) });
      expect(abgelehnt.status).toBe(422);
      expect(abgelehnt.json!.error!.message).toBe("Dieser Beleg ist eine Vorlagegrundlage und wird nicht gebucht.");
      expect(await journal(id)).toEqual([]);
    });

    it("lässt einen Beleg in Fremdwährung ohne Kurs des Monats warten und gibt ihn bei Wiederholung nicht noch einmal frei", async () => {
      const id = await beleg({
        documentDate: today(),
        currency: "USD",
        exchangeRate: null,
        amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
      } as Partial<Eingabe>);
      const t = await token(["belege:buchen"]);
      const v = await version(t, id);
      const wartet = await send(t, "POST", `/belege/${id}/buchen`, { version: v });
      expect(wartet.status).toBe(200);
      expect(wartet.json).toMatchObject({ bookedNow: true, status: "wartend", booked: false });
      const wieder = await send(t, "POST", `/belege/${id}/buchen`, { version: v });
      expect(wieder.status).toBe(200);
      expect(wieder.json).toMatchObject({ bookedNow: false, status: "wartend" });
      // Auch mit der Version nach der Freigabe: schon freigegeben, nichts Neues
      const danach = await version(t, id);
      expect((await send(t, "POST", `/belege/${id}/buchen`, { version: danach })).json).toMatchObject({ bookedNow: false, version: danach });
      expect(await journal(id)).toEqual([]);
    });

    it("nennt eine mögliche Dublette in der Vorschau und bucht erst mit duplicateConfirmed", async () => {
      const erste = await beleg({ invoiceNumber: "RE-2026-77" });
      await belege.bookDocument(actor, erste);
      // Groß- und Kleinschreibung zählen nicht, wie im Buchungsdialog
      const zweite = await beleg({ invoiceNumber: "re-2026-77" });
      const t = await token(["belege:buchen"]);
      const vorschau = await send(t, "GET", `/belege/${zweite}/buchungsvorschau`);
      expect(vorschau.json).toMatchObject({ problem: null, duplicates: [{ id: erste, invoiceNumber: "RE-2026-77", booked: true }] });
      const v = vorschau.json!.version as string;
      const dublette = await send(t, "POST", `/belege/${zweite}/buchen`, { version: v });
      expect(dublette.status).toBe(409);
      expect(dublette.json!.error!.message).toContain("Mögliche Dublette");
      expect(dublette.json!.error!.issues).toEqual([{ path: "duplicateConfirmed", message: expect.stringContaining(erste) }]);
      expect(await journal(zweite)).toEqual([]);
      const bestaetigt = await send(t, "POST", `/belege/${zweite}/buchen`, { version: v, duplicateConfirmed: true });
      expect(bestaetigt.json).toMatchObject({ bookedNow: true, status: "gebucht" });
    });

    it("meldet nicht „schon gebucht“, wenn in Haben ein anderer Stand gebucht wurde", async () => {
      const id = await beleg();
      const t = await token(["belege:buchen"]);
      const gelesen = await version(t, id);
      await belege.updateDocument(
        actor,
        id,
        mitKontierung({
          supplierName: "Beispiel Hosting GmbH",
          supplierUstId: "",
          invoiceNumber: "R-anders",
          documentDate: "2026-09-15",
          dueDate: null,
          category: "software",
          payment: "bank",
          note: "",
          amounts: [{ taxRate: 1900, net: 30_000, tax: 5_700 }],
        }),
      );
      const freigegeben = await version(t, id);
      await belege.bookDocument(actor, id);
      const anderer = await send(t, "POST", `/belege/${id}/buchen`, { version: gelesen });
      expect(anderer.status).toBe(409);
      expect(anderer.json!.error!.message).toContain("nicht mit dem Stand dieser version");
      // Mit dem Stand, der gebucht wurde: schon gebucht, ohne zweite Buchung
      expect((await send(t, "POST", `/belege/${id}/buchen`, { version: freigegeben })).json).toMatchObject({ bookedNow: false, status: "gebucht" });
      expect((await sql`select count(*)::int as n from journal_entries where source_type = 'document' and source_id = ${id}`)[0]!.n).toBe(1);
    });

    describe("Freigabe eines Belegs, der auf den Kurs wartet", () => {
      /** Beleg in US-Dollar, über die API freigegeben: Er wartet auf den USt-Kurs des laufenden Monats */
      async function freigegeben() {
        const usd = { documentDate: today(), currency: "USD", exchangeRate: null } as Partial<Eingabe>;
        const id = await beleg({ ...usd, amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }] } as Partial<Eingabe>);
        const t = await token(["belege:buchen"]);
        const v = await version(t, id);
        expect((await send(t, "POST", `/belege/${id}/buchen`, { version: v })).json).toMatchObject({ bookedNow: true, status: "wartend" });
        return { id, t, v };
      }

      it("gilt nach einer Änderung in Haben nicht mehr: 409, auch wenn der geänderte Stand gebucht ist", async () => {
        const { id, t, v } = await freigegeben();
        const geaendert = {
          supplierName: "Beispiel Hosting GmbH",
          supplierUstId: "",
          invoiceNumber: "R-in-euro",
          documentDate: today(),
          dueDate: null,
          category: "software",
          payment: "bank",
          note: "",
          amounts: [{ taxRate: 1900, net: 30_000, tax: 5_700 }],
        } as Eingabe;
        await belege.updateDocument(actor, id, mitKontierung(geaendert));
        const inHaben = await version(t, id);
        await belege.bookDocument(actor, id);

        const alt = await send(t, "POST", `/belege/${id}/buchen`, { version: v });
        expect(alt.status).toBe(409);
        expect(alt.json!.error!.issues).toEqual([{ path: "version", message: "Gebucht ist ein anderer Stand" }]);
        expect((await send(t, "POST", `/belege/${id}/buchen`, { version: inHaben })).json).toMatchObject({ bookedNow: false, status: "gebucht" });
      });

      it("gilt weiter, wenn Haben den Beleg mit dem Kurs des Monats bucht", async () => {
        const { id, t, v } = await freigegeben();
        await sql`insert into exchange_rates (month, currency, rate, source) values (${today().slice(0, 7)}, 'USD', '1.100000', 'bmf')`;
        await belege.applyPublishedRates("system:kurse");
        expect((await send(t, "POST", `/belege/${id}/buchen`, { version: v })).json).toMatchObject({ bookedNow: false, status: "gebucht" });
        expect((await sql`select count(*)::int as n from journal_entries where source_type = 'document' and source_id = ${id}`)[0]!.n).toBe(1);
      });
    });

    it.each(["SKR03", "SKR04"] as const)(
      "bucht mit eingeschalteten Sphären nur mit KOST1 mit Sphäre an jeder Position mit Aufwand (#3325, %s)",
      async (rahmen) => {
        await firma(rahmen, "soll");
        await sql`update company set rechtsform = 'gmbh', sphaeren = true`;
        const [kost1] =
          await sql`insert into cost_centers (dimension, code, name, sphaere, created_by) values ('kost1', 'IDEELL', 'Ideeller Bereich', 'ideell', ${actor}) returning id`;
        const positionen = (kost1Id: string | null) => [
          { category: "hardware", taxRate: 1900, net: 40_000 },
          { category: "telefon", taxRate: 1900, net: 10_000, kost1Id },
        ];
        const amounts = [{ taxRate: 1900, net: 50_000, tax: 9_500 }];
        const t = await token(["belege:buchen"]);

        const ohne = await beleg({ amounts, positions: positionen(null) } as Partial<Eingabe>);
        const vorschau = await send(t, "GET", `/belege/${ohne}/buchungsvorschau`);
        expect(vorschau.json!.problem).toMatch(/Position 2 ohne Sphäre/);
        const abgelehnt = await send(t, "POST", `/belege/${ohne}/buchen`, { version: vorschau.json!.version });
        expect(abgelehnt.status).toBe(422);
        expect(abgelehnt.json!.error!.issues).toEqual([{ path: "lines", message: expect.stringContaining("Position 2 ohne Sphäre") }]);
        expect(await journal(ohne)).toEqual([]);

        const mit = await beleg({ amounts, positions: positionen(kost1!.id as string) } as Partial<Eingabe>);
        const gebucht = await send(t, "POST", `/belege/${mit}/buchen`, { version: await version(t, mit) });
        expect(gebucht.json).toMatchObject({ bookedNow: true, status: "gebucht" });
      },
    );

    it("verlangt in der GbR wie der Buchungsdialog den Gesellschafter, wenn die Buchung ein Privatkonto berührt (#2540)", async () => {
      await sql`update company set rechtsform = 'gbr'`;
      await sql`insert into gbr_partners (id, name) values (1, 'Anna Beispiel'), (2, 'Ben Beispiel')`;
      const t = await token(["belege:buchen"]);
      const buchen = async (id: string, extra = {}) => send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id), ...extra });
      const privat = await beleg({ payment: "privat" });
      const anteil = await beleg({
        positions: [
          { category: "software", taxRate: 1900, net: 7_500 },
          { category: "privatentnahme", taxRate: 1900, net: 2_500 },
        ],
      } as Partial<Eingabe>);
      for (const id of [privat, anteil]) {
        const ohne = await buchen(id);
        expect(ohne.status).toBe(422);
        expect(ohne.json!.error!.issues).toEqual([{ path: "gbrPartnerNumber", message: expect.stringContaining("Gesellschafter") }]);
        expect(await journal(id)).toEqual([]);
        expect((await buchen(id, { gbrPartnerNumber: 2 })).json).toMatchObject({ bookedNow: true, status: "gebucht" });
        const partner = await sql`select distinct gbr_partner_number as n from journal_entries where source_type = 'document' and source_id = ${id}`;
        expect(partner.map((row) => row.n)).toEqual([2]);
      }
      // Über die Bank und ganz betrieblich: kein Privatkonto, kein Gesellschafter
      expect((await buchen(await beleg())).json).toMatchObject({ bookedNow: true });
    });

    it.each([
      ["in Euro", {}],
      [
        "in US-Dollar ohne Kurs des Monats",
        { documentDate: today(), currency: "USD", exchangeRate: null, amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }] },
      ],
    ])("lehnt in der GbR einen unbekannten Gesellschafter und eine Wahl ohne Privatkonto mit 422 am Feld ab, nichts gespeichert (%s)", async (_, felder) => {
      await sql`update company set rechtsform = 'gbr'`;
      await sql`insert into gbr_partners (id, name) values (1, 'Anna Beispiel'), (2, 'Ben Beispiel')`;
      const t = await token(["belege:buchen"]);
      for (const [payment, gbrPartnerNumber, grund] of [
        ["privat", 3, "Gesellschafter nicht gefunden."],
        ["bank", 1, "Die Gesellschafterauswahl gilt für Einlagen und Entnahmen einer GbR."],
      ] as const) {
        const id = await beleg({ ...felder, payment } as Partial<Eingabe>);
        const v = await version(t, id);
        const abgelehnt = await send(t, "POST", `/belege/${id}/buchen`, { version: v, gbrPartnerNumber });
        expect(abgelehnt.status).toBe(422);
        expect(abgelehnt.json!.error!.issues).toEqual([{ path: "gbrPartnerNumber", message: grund }]);
        expect(await journal(id)).toEqual([]);
        expect((await send(t, "GET", `/belege/${id}`)).json).toMatchObject({ version: v, status: "neu" });
      }
    });

    it("nennt bei einem Beleg, der auf den Kurs warten kann, nur was wirklich fehlt, nicht den Kurs", async () => {
      const usd = { documentDate: today(), currency: "USD", exchangeRate: null, supplierName: "" };
      const id = await beleg({ ...usd, amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }] } as Partial<Eingabe>);
      const t = await token(["belege:buchen"]);
      const abgelehnt = await send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id) });
      expect(abgelehnt.status).toBe(422);
      expect(abgelehnt.json!.error!.issues!.map((i) => i.path)).toEqual(["supplierName"]);
    });

    it("lehnt ein Datum im abgeschlossenen Jahr mit 422 ab", async () => {
      const id = await beleg();
      await sql`insert into year_closings (year) values (2026)`;
      const t = await token(["belege:buchen"]);
      const abgelehnt = await send(t, "POST", `/belege/${id}/buchen`, { version: await version(t, id) });
      expect(abgelehnt.status).toBe(422);
      expect(abgelehnt.json!.error!.message).toContain("2026");
      // Kein einzelnes Feld: Der Grund gilt dem ganzen Beleg
      expect(abgelehnt.json!.error!.issues).toEqual([{ path: "", message: abgelehnt.json!.error!.message }]);
      expect(await journal(id)).toEqual([]);
    });
  });
});
