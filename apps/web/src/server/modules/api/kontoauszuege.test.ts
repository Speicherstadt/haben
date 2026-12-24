import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Kontoauszug als Entwurf über die REST-API (#3867): POST /api/v1/kontoauszuege mit dem Recht kontoauszuege:anlegen.
 * Dieselben Prüfungen wie in der Oberfläche; Festschreiben und Stornieren gibt es über die API nicht. Erfundene Daten.
 */

/** Kleinste Datei, die Haben am Inhalt als PDF erkennt; der Text macht jede Datei eindeutig */
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n% ${text}\n%%EOF\n`);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const IBAN = "DE45120300001234567890";

describe.skipIf(!testDatabaseUrl)("REST-API /api/v1/kontoauszuege (Postgres, #3867)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let bank: typeof import("../bank/index.ts");
  let schemas: typeof import("./kontoauszuege.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let konto: string;
  let zweitkonto: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    bank = await import("../bank/index.ts");
    schemas = await import("./kontoauszuege.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, bank_statement_cancellations, bank_statement_transactions, bank_statements, seals,
      bank_manual_entries, bank_neutralizations, allocations, import_sources, bank_transactions, bank_imports, psp_connections, bank_accounts,
      journal_lines, journal_entries, company, audit_log cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist')`;
    await mcp.setMcpEnabled(actor, true);
    konto = (await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE45 1203 0000 1234 5678 90" })).id;
    zweitkonto = (await bank.createAccount(actor, { name: "Rücklage", iban: "DE89 3704 0044 0532 0130 00" })).id;
  });

  type Scope = import("../mcp/index.ts").TokenScope;
  type Json = Record<string, unknown> & { error?: { code: string; message: string; existingId?: string; issues?: { path: string; message: string }[] } };

  async function token(scopes: Scope[] = ["kontoauszuege:anlegen"], name = "Ablage") {
    return (await mcp.createMcpToken({ name, days: 30, scopes }, new Date(), actor)).token;
  }

  const felder = (mehr: Record<string, string> = {}): Record<string, string> => ({
    iban: IBAN,
    periodFrom: "2026-03-01",
    periodTo: "2026-03-31",
    number: "3/2026",
    openingBalance: "100000",
    closingBalance: "214410",
    ...mehr,
  });

  /** Formular wie von curl -F; `ohne` lässt Felder weg, `datei: null` die Datei */
  async function upload(
    tokenValue: string,
    options: { datei?: Uint8Array<ArrayBuffer> | null; filename?: string; felder?: Record<string, string>; ohne?: string[] } = {},
  ) {
    const form = new FormData();
    const datei = options.datei === undefined ? pdf("Auszug März") : options.datei;
    if (datei) form.set("datei", new File([datei], options.filename ?? "Kontoauszug_2026_03.pdf"));
    for (const [name, value] of Object.entries(options.felder ?? felder())) if (!options.ohne?.includes(name)) form.set(name, value);
    const response = await api.handleApiRequest(
      new Request("http://localhost:3000/api/v1/kontoauszuege", { method: "POST", headers: { Authorization: `Bearer ${tokenValue}` }, body: form }),
    );
    const text = await response.text();
    return { status: response.status, json: (text ? JSON.parse(text) : null) as Json | null };
  }

  const auszuege = () => sql`select id, bank_account_id, period_from::text as von, period_to::text as bis, number, opening_balance, closing_balance,
    filename, mime_type, locked_at, created_by from bank_statements order by created_at`;

  it("legt mit dem Recht kontoauszuege:anlegen einen Entwurf ohne Umsätze an, der unter Kontoauszüge steht; Akteur ist das Token", async () => {
    const t = await token();
    const antwort = await upload(t);
    expect(antwort.status).toBe(201);
    const auszug = schemas.bankStatementSchema.parse(antwort.json);
    expect(auszug).toMatchObject({
      bankAccountId: konto,
      accountName: "Geschäftskonto",
      iban: IBAN,
      filename: "Kontoauszug_2026_03.pdf",
      mimeType: "application/pdf",
      periodFrom: "2026-03-01",
      periodTo: "2026-03-31",
      number: "3/2026",
      openingBalance: 100_000,
      closingBalance: 214_410,
      locked: false,
      url: `http://localhost:3000/bank/auszuege?konto=${konto}`,
    });

    // Derselbe Entwurf wie aus der Oberfläche: in der Liste des Kontos, ohne Umsätze, nicht festgeschrieben
    const liste = await bank.auszugListe(konto);
    expect(liste).toEqual([expect.objectContaining({ id: auszug.id, number: "3/2026", lockedAt: null, cancelledAt: null, transactionIds: [] })]);

    const [zeile] = await auszuege();
    expect(zeile!.created_by).toMatch(/^api:[0-9a-f-]{36}:Ablage$/);
    const [eintrag] = await sql`select actor from audit_log where table_name = 'bank_statements' and row_id = ${auszug.id} order by seq desc limit 1`;
    expect(eintrag!.actor).toBe(zeile!.created_by);
  });

  it("nimmt das Konto auch über seine Kennung und die IBAN mit Leerzeichen und in Kleinbuchstaben", async () => {
    const t = await token();
    const perKennung = await upload(t, { felder: { bankAccountId: zweitkonto, periodFrom: "2026-02-01", periodTo: "2026-02-28" } });
    expect(perKennung.status).toBe(201);
    expect(perKennung.json).toMatchObject({ bankAccountId: zweitkonto, number: "", openingBalance: null, closingBalance: null });
    const perIban = await upload(t, {
      datei: pdf("Auszug April"),
      felder: felder({ iban: "de45 1203 0000 1234 5678 90", openingBalance: "", closingBalance: "-4590" }),
    });
    expect(perIban.status).toBe(201);
    expect(perIban.json).toMatchObject({ bankAccountId: konto, openingBalance: null, closingBalance: -4590 });
  });

  it("dieselbe Datei ein zweites Mal legt nichts an und gibt den vorhandenen Auszug unverändert mit 200 zurück, auch festgeschrieben", async () => {
    const t = await token();
    const erster = await upload(t);
    const zweiter = await upload(t, { felder: felder({ number: "anders", periodFrom: "2026-01-01" }) });
    expect(zweiter.status).toBe(200);
    expect(zweiter.json).toEqual(erster.json);
    expect(await auszuege()).toHaveLength(1);

    await bank.auszugFestschreiben(actor, String(erster.json!.id));
    const dritter = await upload(t);
    expect(dritter.status).toBe(200);
    expect(dritter.json).toMatchObject({ id: erster.json!.id, locked: true });
    expect(await auszuege()).toHaveLength(1);
  });

  it("nach dem Storno in Haben zählt das alte Exemplar nicht: dieselbe Datei wird ein neuer Entwurf", async () => {
    const t = await token();
    const erster = await upload(t);
    await bank.auszugFestschreiben(actor, String(erster.json!.id));
    await bank.auszugStornieren(actor, String(erster.json!.id));
    const neu = await upload(t);
    expect(neu.status).toBe(201);
    expect(neu.json!.id).not.toBe(erster.json!.id);
  });

  it("dieselbe Datei an einem anderen Konto: 409 mit existingId, nichts angelegt", async () => {
    const t = await token();
    const erster = await upload(t);
    const anderes = await upload(t, { felder: felder({ iban: "DE89370400440532013000" }) });
    expect(anderes.status).toBe(409);
    expect(anderes.json!.error).toMatchObject({ code: "conflict", existingId: erster.json!.id });
    expect(await auszuege()).toHaveLength(1);
  });

  it("verlangt genau dieses Recht: andere Rechte, auch bank:importieren, reichen nicht", async () => {
    const andere = await token(["bank:importieren", "belege:anlegen", "belege:buchen", "uebersicht:lesen", "haben:lesen"]);
    const antwort = await upload(andere);
    expect(antwort.status).toBe(403);
    expect(antwort.json!.error!.message).toContain("kontoauszuege:anlegen");
    expect((await upload("hb_falsch")).status).toBe(401);
    expect(await auszuege()).toHaveLength(0);
  });

  it("Festschreiben, Stornieren, Ändern, Löschen und Lesen haben keine Route: Das Recht öffnet nur POST /kontoauszuege", async () => {
    const { API_ROUTES, routeScopes } = await import("./routes.ts");
    const mitRecht = API_ROUTES.filter((route) => routeScopes(route).includes("kontoauszuege:anlegen"));
    expect(mitRecht.map((route) => `${route.method} ${route.path}`)).toEqual(["POST /kontoauszuege"]);
    expect(API_ROUTES.filter((route) => /auszu/i.test(route.path)).map((route) => `${route.method} ${route.path}`)).toEqual(["POST /kontoauszuege"]);

    const t = await token();
    const { json } = await upload(t);
    const versuch = (method: string, path: string) =>
      api.handleApiRequest(new Request(`http://localhost:3000/api/v1${path}`, { method, headers: { Authorization: `Bearer ${t}` } }));
    expect((await versuch("POST", `/kontoauszuege/${String(json!.id)}/festschreiben`)).status).toBe(404);
    expect((await versuch("POST", `/kontoauszuege/${String(json!.id)}/stornieren`)).status).toBe(404);
    expect((await versuch("DELETE", "/kontoauszuege")).status).toBe(405);
    expect((await versuch("GET", "/kontoauszuege")).status).toBe(405);
    expect((await auszuege())[0]!.locked_at).toBeNull();
  });

  it("unbekanntes oder ausgeschlossenes Konto: 404 mit verständlicher Meldung", async () => {
    const t = await token();
    const unbekannt = await upload(t, { felder: felder({ iban: "DE02120300000000202051" }) });
    expect(unbekannt.status).toBe(404);
    expect(unbekannt.json!.error!.message).toBe("Dieses Konto gibt es in Haben nicht, oder es ist ausgeschlossen. Die Konten stehen unter Bank.");
    expect(
      (await upload(t, { felder: { bankAccountId: "00000000-0000-4000-8000-000000000000", periodFrom: "2026-03-01", periodTo: "2026-03-31" } })).status,
    ).toBe(404);
    await sql`update bank_accounts set excluded_at = now() where id = ${zweitkonto}`;
    expect((await upload(t, { felder: felder({ iban: "DE89370400440532013000" }) })).status).toBe(404);
    expect(await auszuege()).toHaveLength(0);
  });

  it("ungültige Angaben: 400 mit dem Feld; Zeitraum in der Zukunft: 422", async () => {
    const t = await token();
    const fehler = async (mehr: Record<string, string>, ohne: string[] = []) => {
      const antwort = await upload(t, { felder: felder(mehr), ohne });
      return [antwort.status, antwort.json!.error!.code, antwort.json!.error!.issues?.map((i) => i.path).join(",") ?? antwort.json!.error!.message];
    };
    expect(await fehler({ periodFrom: "2026-04-01" })).toEqual([400, "validation_failed", "periodTo"]);
    expect((await upload(t, { felder: felder({ periodFrom: "2026-04-01" }) })).json!.error!.message).toContain("Der Zeitraum endet vor seinem Beginn.");
    expect(await fehler({ periodTo: "31.03.2026" })).toEqual([400, "validation_failed", "periodTo"]);
    expect(await fehler({}, ["periodFrom"])).toEqual([400, "validation_failed", "periodFrom"]);
    expect(await fehler({ openingBalance: "1.234,56" })).toEqual([400, "validation_failed", "openingBalance"]);
    expect(await fehler({ closingBalance: "999999999999" })).toEqual([400, "validation_failed", "closingBalance"]);
    expect(await fehler({ number: "x".repeat(101) })).toEqual([400, "validation_failed", "number"]);
    expect(await fehler({ bankAccountId: konto })).toEqual([400, "validation_failed", "iban"]);
    expect(await fehler({}, ["iban"])).toEqual([400, "validation_failed", "iban"]);
    expect(await fehler({ transactionIds: "00000000-0000-4000-8000-000000000000" })).toEqual([400, "validation_failed", ""]);
    expect(await fehler({ periodFrom: "2999-01-01", periodTo: "2999-01-31" })).toEqual([422, "unprocessable", "Der Zeitraum endet in der Zukunft."]);
    expect(await auszuege()).toHaveLength(0);
  });

  it("falsches Format 415, leere Datei und fehlende Datei 400, zu große Datei 413; der Typ zählt am Inhalt, nicht am Namen", async () => {
    const t = await token();
    const text = await upload(t, { datei: new TextEncoder().encode("Buchungstag;Betrag\n02.03.2026;1190,00\n"), filename: "auszug.pdf" });
    expect(text.status).toBe(415);
    expect(text.json!.error!.message).toBe("auszug.pdf: Als Kontoauszug sind PDF, JPEG und PNG erlaubt.");
    expect((await upload(t, { datei: new Uint8Array(0) })).status).toBe(400);
    const ohne = await upload(t, { datei: null });
    expect([ohne.status, ohne.json!.error!.issues?.[0]?.path]).toEqual([400, "datei"]);
    const gross = new Uint8Array(20 * 1024 * 1024 + 1);
    gross.set(pdf("zu groß"));
    expect((await upload(t, { datei: gross })).status).toBe(413);
    expect(await auszuege()).toHaveLength(0);

    const bild = await upload(t, { datei: PNG, filename: "..\\..\\scan.pdf" });
    expect(bild.status).toBe(201);
    expect(bild.json).toMatchObject({ mimeType: "image/png", filename: "scan.pdf" });
  });
});
