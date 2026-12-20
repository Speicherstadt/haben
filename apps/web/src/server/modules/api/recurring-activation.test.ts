import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

describe.skipIf(!testDatabaseUrl)("REST-API: wiederkehrende Vorlagen aktivieren und pausieren", () => {
  let api: typeof import("./index.ts");
  type Scope = import("../mcp/index.ts").TokenScope;
  let mcp: typeof import("../mcp/index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let sql: postgres.Sql;
  let createToken: string;
  let editToken: string;
  let activateToken: string;
  let readToken: string;
  let contactId: string;
  let contactWithMail: string;
  const actor = "test-user";
  const collection = "/rechnungen/wiederkehrend";
  const path = (id: string) => `${collection}/${id}`;
  const aktivieren = (id: string) => `${path(id)}/aktivieren`;
  const pausieren = (id: string) => `${path(id)}/pausieren`;
  /** Quelle der Abo-Plattform: Vorlagen tragen sie als externalSource, das Token zum Aktivieren gilt nur für sie */
  const quelle = "abo-plattform";

  beforeAll(async () => {
    // Heute ist der 20.01.2026: Termine ab dem 31.01. liegen in der Zukunft, frühere sind verpasst
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-20T12:00:00Z") });
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', true)`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    await mcp.setMcpEnabled(actor, true);
    const token = async (scopes: Scope[]) => (await mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes }, new Date(), actor)).token;
    createToken = await token(["kontakte:schreiben", "rechnungen:vorlagen-anlegen"]);
    editToken = await token(["rechnungen:vorlagen-bearbeiten"]);
    readToken = await token(["rechnungen:lesen"]);
    const adresse = { strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg" };
    contactId = (await (await call(createToken, "POST", "/kontakte", { name: "Kunde ohne Adresse", ...adresse })).json()).id;
    contactWithMail = (await (await call(createToken, "POST", "/kontakte", { name: "Kunde mit Adresse", email: "kunde@example.com", ...adresse })).json()).id;
    // Die Quelle gibt es erst, wenn der Dienst eine Vorlage mit ihr angelegt hat
    await create();
    activateToken = (
      await mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes: ["rechnungen:vorlagen-aktivieren"], finalizeSource: quelle }, new Date(), actor)
    ).token;
  }, 30_000);

  afterAll(async () => {
    vi.useRealTimers();
    await sql?.end();
  });

  function call(token: string, method: string, requestPath: string, body?: object) {
    return api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${requestPath}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  async function create(overrides: object = {}) {
    const response = await call(createToken, "POST", collection, {
      name: "Abo",
      contactId,
      nextDate: "2026-01-31",
      recurrence: "P1M",
      lines: [{ description: "Abo {monat} {jahr}", quantity: 1000, unit: "Stk.", unitPrice: 5000, taxRate: 0 }],
      externalSource: quelle,
      ...overrides,
    });
    expect(response.status).toBe(201);
    return (await response.json()).id as string;
  }

  const stored = async (id: string) => (await rechnungen.getRecurring(id))!.recurring;
  const audits = (id: string) =>
    sql`select actor from audit_log where table_name = 'recurring_invoices' and action = 'UPDATE' and new_value->>'id' = ${id} order by seq`;

  it("verlangt das eigene Recht: Anlegen und Bearbeiten allein aktivieren und pausieren nichts", async () => {
    const id = await create();
    for (const token of [createToken, editToken, readToken]) {
      expect((await call(token, "POST", aktivieren(id), {})).status).toBe(403);
      expect((await call(token, "POST", pausieren(id))).status).toBe(403);
    }
    expect(await stored(id)).toMatchObject({ active: false, mode: "entwurf", sendByMail: false });
  });

  it("ein Token bekommt das Recht nur mit einer Quelle, aus der es Rechnungen oder Vorlagen gibt", async () => {
    const recht = { name: "Abo-Plattform", days: 30 as const, scopes: ["rechnungen:vorlagen-aktivieren" as Scope] };
    await expect(mcp.createMcpToken(recht, new Date(), actor)).rejects.toThrow(/Quelle wählen/);
    await expect(mcp.createMcpToken({ ...recht, finalizeSource: "unbekannt" }, new Date(), actor)).rejects.toThrow(/noch keine Rechnungen und keine Vorlagen/);
    const { id } = await mcp.createMcpToken({ ...recht, finalizeSource: quelle }, new Date(), actor);
    expect((await mcp.listMcpTokens(new Date(), actor)).find((t) => t.id === id)).toMatchObject({ finalizeSource: quelle });
  });

  it("legt die Vorlage mit ihrer Quelle an; das Änderungsprotokoll nennt sie, PATCH ändert sie nicht", async () => {
    const id = await create();
    expect(await stored(id)).toMatchObject({ externalSource: quelle });
    expect(await (await call(readToken, "GET", path(id))).json()).toMatchObject({ externalSource: quelle });
    const [angelegt] = await sql`select new_value->>'external_source' as quelle from audit_log
      where table_name = 'recurring_invoices' and action = 'INSERT' and new_value->>'id' = ${id}`;
    expect(angelegt).toMatchObject({ quelle });
    expect((await call(editToken, "PATCH", path(id), { externalSource: "anderer-dienst" })).status).toBe(400);
    expect((await call(createToken, "POST", collection, { name: "Abo", externalSource: "Mit Leerzeichen" })).status).toBe(400);
    expect(await stored(id)).toMatchObject({ externalSource: quelle });
  });

  it("schaltet nur Vorlagen der eigenen Quelle: fremde Quelle, ohne Quelle und in Haben angelegte 403", async () => {
    const fremd = await create({ externalSource: "anderer-dienst" });
    const ohneQuelle = await create({ externalSource: undefined });
    const ausHaben = (
      await rechnungen.createRecurring(actor, {
        name: "Wartung",
        active: true,
        contactId,
        format: "zugferd",
        paymentTermDays: 14,
        note: "",
        taxTreatment: "kleinunternehmer",
        exemptionReason: "",
        lines: [{ description: "Wartung", quantity: 1000, unit: "Stk.", unitPrice: 5000, taxRate: 0 }],
        recurrence: "P1M",
        nextDate: "2026-01-31",
        endDate: null,
        servicePeriod: "laufend",
        mode: "entwurf",
      })
    ).id;
    expect(await stored(ohneQuelle)).toMatchObject({ externalSource: null });
    expect(await stored(ausHaben)).toMatchObject({ externalSource: null, active: true });
    for (const id of [fremd, ohneQuelle, ausHaben]) {
      const aktiviert = await call(activateToken, "POST", aktivieren(id), { mode: "festschreiben" });
      expect(aktiviert.status).toBe(403);
      expect(await aktiviert.json()).toMatchObject({ error: { code: "forbidden", message: expect.stringContaining(quelle) } });
      expect((await call(activateToken, "POST", pausieren(id))).status).toBe(403);
    }
    expect(await stored(fremd)).toMatchObject({ active: false, mode: "entwurf" });
    expect(await stored(ohneQuelle)).toMatchObject({ active: false, mode: "entwurf" });
    expect(await stored(ausHaben)).toMatchObject({ active: true, mode: "entwurf" });
    expect(await audits(ausHaben)).toHaveLength(0);
    await sql`update recurring_invoices set active = false where id = ${ausHaben}`;
  });

  it("lehnt ab, wenn der nächste Termin verpasst ist, und nennt die Zahl; mit nachholen holt der Lauf sie nach", async () => {
    await sql`update recurring_invoices set active = false where active`;
    const id = await create({ nextDate: "2025-11-30" });
    const abgelehnt = await call(activateToken, "POST", aktivieren(id), { mode: "festschreiben" });
    expect(abgelehnt.status).toBe(422);
    // Verpasst sind der 30.11. und der 30.12.2025 (Ankertag 30); der 30.01.2026 kommt erst noch
    expect(await abgelehnt.json()).toMatchObject({ error: { code: "unprocessable", message: expect.stringMatching(/2 verpasste Termine.*nachholen/) } });
    expect(await stored(id)).toMatchObject({ active: false, mode: "entwurf" });
    expect(await audits(id)).toHaveLength(0);

    const nachgeholt = await call(activateToken, "POST", aktivieren(id), { mode: "festschreiben", nachholen: true });
    expect(nachgeholt.status).toBe(200);
    expect(await nachgeholt.json()).toMatchObject({ status: "aktiv", mode: "festschreiben" });
    expect(await rechnungen.runDueRecurring("2026-01-20", kleinunternehmerStand)).toMatchObject({ created: 2, finalized: 2, errors: [] });
    expect(await stored(id)).toMatchObject({ active: true, nextDate: "2026-01-30" });

    // Ein Termin heute ist nicht verpasst, den erzeugt der Lauf heute
    const heute = await create({ nextDate: "2026-01-20" });
    expect((await call(activateToken, "POST", aktivieren(heute), {})).status).toBe(200);
    await sql`update recurring_invoices set active = false where active`;
  });

  it("ein Ablaufwechsel während des Laufs gilt ab dem nächsten Lauf", async () => {
    await sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(activateToken, "POST", aktivieren(id), {})).status).toBe(200);

    // Der Lauf hat die Vorlage im Entwurfsmodus gelesen und wartet beim Anlegen der Rechnung; jetzt stellt der Dienst um
    const sperre = await sql.reserve();
    try {
      await sperre`begin`;
      await sperre`lock table invoices in share mode`;
      const lauf = rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand);
      for (let i = 0; i < 100; i++) {
        const [{ wartend }] = await sql`select count(*)::int as wartend from pg_locks where not granted and relation = 'invoices'::regclass`;
        if (wartend > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect((await call(activateToken, "POST", aktivieren(id), { mode: "festschreiben" })).status).toBe(200);
      await sperre`commit`;
      expect(await lauf).toMatchObject({ created: 1, finalized: 0 });
    } finally {
      sperre.release();
    }

    // Die Rechnung dieses Laufs bleibt Entwurf; der Ablauf steht danach auf festschreiben, der nächste Lauf schreibt fest
    expect(await stored(id)).toMatchObject({ active: true, mode: "festschreiben", nextDate: "2026-02-28" });
    expect(await rechnungen.runDueRecurring("2026-02-28", kleinunternehmerStand)).toMatchObject({ created: 1, finalized: 1, errors: [] });
    const rechnungenDerVorlage = (await rechnungen.getRecurring(id))!.invoices;
    expect(rechnungenDerVorlage.map((i) => [i.recurringDate, i.status])).toEqual([
      ["2026-02-28", "final"],
      ["2026-01-31", "draft"],
    ]);
    await sql`update recurring_invoices set active = false where active`;
  });

  it("aktiviert eine pausierte Vorlage ohne Angaben im gespeicherten Ablauf und protokolliert das Token", async () => {
    const id = await create();
    const response = await call(activateToken, "POST", aktivieren(id), {});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, status: "aktiv", mode: "entwurf", sendByMail: false, url: `http://localhost:3000${path(id)}` });
    expect(await stored(id)).toMatchObject({ active: true, mode: "entwurf", sendByMail: false });
    const log = await audits(id);
    expect(log).toHaveLength(1);
    expect(log[0]!.actor).toMatch(/^api:[0-9a-f-]{36}:Abo-Plattform$/);

    // Wiederholen ändert nichts und schreibt nichts
    expect((await call(activateToken, "POST", aktivieren(id), {})).status).toBe(200);
    expect(await audits(id)).toHaveLength(1);
  });

  it("setzt den Ablauf am Termin; die Rechnung schreibt der Lauf wie bei einer in Haben aktivierten Vorlage fest", async () => {
    await sql`update recurring_invoices set active = false where active`;
    const id = await create();
    const response = await call(activateToken, "POST", aktivieren(id), { mode: "festschreiben" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "aktiv", mode: "festschreiben", sendByMail: false });

    expect(await rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand)).toMatchObject({ created: 1, finalized: 1, mailed: 0, errors: [] });
    const [invoice] = (await rechnungen.getRecurring(id))!.invoices;
    expect(invoice).toMatchObject({ status: "final", number: expect.any(String), recurringDate: "2026-01-31" });
    const [festgeschrieben] =
      await sql`select actor from audit_log where table_name = 'invoices' and action = 'UPDATE' and new_value->>'id' = ${invoice!.id} and new_value->>'status' = 'final' order by seq desc limit 1`;
    expect(festgeschrieben!.actor).toBe(rechnungen.RECURRING_ACTOR);

    // Ablauf an der aktiven Vorlage wechseln, ohne sie anzuhalten
    const zurueck = await call(activateToken, "POST", aktivieren(id), { mode: "entwurf" });
    expect(await zurueck.json()).toMatchObject({ status: "aktiv", mode: "entwurf", sendByMail: false });
  });

  it("nimmt den Versand per E-Mail nur mit Festschreiben, E-Mail-Zugang und Adresse des Kunden an", async () => {
    const ohneAdresse = await create();
    const mitAdresse = await create({ contactId: contactWithMail });
    const senden = { mode: "festschreiben", sendByMail: true };

    const nurEntwurf = await call(activateToken, "POST", aktivieren(mitAdresse), { mode: "entwurf", sendByMail: true });
    expect(nurEntwurf.status).toBe(422);
    const ohneZugang = await call(activateToken, "POST", aktivieren(mitAdresse), senden);
    expect(ohneZugang.status).toBe(422);
    expect(await ohneZugang.json()).toMatchObject({ error: { code: "unprocessable", message: expect.stringContaining("E-Mail-Zugang") } });

    const mail = await import("../mail/index.ts");
    await mail.saveMailSettings(actor, {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "haben@example.com",
      reminderTo: "max@example.com",
      remindersEnabled: false,
      reminderDays: [7, 1],
    } as never);
    const ohneEmpfaenger = await call(activateToken, "POST", aktivieren(ohneAdresse), senden);
    expect(ohneEmpfaenger.status).toBe(422);
    expect(await ohneEmpfaenger.json()).toMatchObject({ error: { message: expect.stringContaining("E-Mail-Adresse") } });
    for (const id of [ohneAdresse, mitAdresse]) expect(await stored(id)).toMatchObject({ active: false, mode: "entwurf", sendByMail: false });

    const response = await call(activateToken, "POST", aktivieren(mitAdresse), senden);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "aktiv", mode: "festschreiben", sendByMail: true });
    // Ohne Angaben bleibt der gespeicherte Ablauf; zurück auf Entwurf nimmt den Versand mit
    expect(await (await call(activateToken, "POST", aktivieren(mitAdresse), {})).json()).toMatchObject({ mode: "festschreiben", sendByMail: true });
    expect(await (await call(activateToken, "POST", aktivieren(mitAdresse), { mode: "entwurf" })).json()).toMatchObject({ mode: "entwurf", sendByMail: false });
  });

  it("aktiviert eine Vorlage mit Lastschrift nur mit einem Mandat, das am Einzugstag gilt", async () => {
    const stammdaten = await import("../stammdaten/index.ts");
    const id = await create({ contactId: contactWithMail, paymentMethod: "lastschrift", nextDate: "2026-03-31" });
    const ohneMandat = await call(activateToken, "POST", aktivieren(id), {});
    expect(ohneMandat.status).toBe(422);
    expect(await ohneMandat.json()).toMatchObject({ error: { message: expect.stringContaining("Lastschriftmandat") } });
    expect(await stored(id)).toMatchObject({ active: false });

    await stammdaten.createMandate(
      actor,
      contactWithMail,
      {
        reference: "ABO-0001",
        signedOn: "2026-01-15",
        scheme: "CORE",
        firstSequence: "FRST",
        debtorName: "Kunde mit Adresse",
        debtorIban: "DE02120300000000202051",
      },
      "2026-02-01",
    );
    expect((await call(activateToken, "POST", aktivieren(id), {})).status).toBe(200);
    expect(await stored(id)).toMatchObject({ active: true, paymentMethod: "lastschrift" });
  });

  it("aktiviert keine beendete Vorlage und löscht beim Aktivieren den Fehler des letzten Laufs", async () => {
    const beendet = await create();
    await sql`update recurring_invoices set next_date = '2026-03-31', end_date = '2026-02-28' where id = ${beendet}`;
    const response = await call(activateToken, "POST", aktivieren(beendet), {});
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: { message: expect.stringContaining("Enddatum") } });

    const mitFehler = await create();
    await sql`update recurring_invoices set last_error = 'Letzter Lauf fehlgeschlagen' where id = ${mitFehler}`;
    expect(await (await call(activateToken, "POST", aktivieren(mitFehler), {})).json()).toMatchObject({ status: "aktiv", lastError: null });
  });

  it("pausiert eine aktive Vorlage, danach lässt sie sich ändern und mit ihrem Ablauf wieder aktivieren", async () => {
    await sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(activateToken, "POST", aktivieren(id), { mode: "festschreiben" })).status).toBe(200);
    expect((await call(editToken, "PATCH", path(id), { name: "Abo Plus" })).status).toBe(409);

    const pausiert = await call(activateToken, "POST", pausieren(id));
    expect(pausiert.status).toBe(200);
    expect(await pausiert.json()).toMatchObject({ id, status: "pausiert", mode: "festschreiben" });
    expect(await rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand)).toMatchObject({ created: 0 });
    const eintraege = (await audits(id)).length;
    expect((await call(activateToken, "POST", pausieren(id))).status).toBe(200);
    expect(await audits(id)).toHaveLength(eintraege);

    expect((await call(editToken, "PATCH", path(id), { name: "Abo Plus", endDate: "2026-12-31" })).status).toBe(200);
    expect(await (await call(activateToken, "POST", aktivieren(id), {})).json()).toMatchObject({
      name: "Abo Plus",
      status: "aktiv",
      mode: "festschreiben",
      endDate: "2026-12-31",
    });
    expect((await audits(id)).every((row) => /^api:/.test(row.actor))).toBe(true);
  });

  it("bleibt pausiert, wenn der Aufruf kommt, während der Lauf die Vorlage abarbeitet", async () => {
    await sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(activateToken, "POST", aktivieren(id), {})).status).toBe(200);

    // Der Lauf hat die Vorlage gelesen und wartet beim Anlegen der Rechnung; in dieser Zeit pausiert der Dienst
    const sperre = await sql.reserve();
    try {
      await sperre`begin`;
      await sperre`lock table invoices in share mode`;
      const lauf = rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand);
      for (let i = 0; i < 100; i++) {
        const [{ wartend }] = await sql`select count(*)::int as wartend from pg_locks where not granted and relation = 'invoices'::regclass`;
        if (wartend > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect((await call(activateToken, "POST", pausieren(id))).status).toBe(200);
      await sperre`commit`;
      expect(await lauf).toMatchObject({ created: 1 });
    } finally {
      sperre.release();
    }

    // Die Rechnung des Termins entsteht noch, danach steht die Vorlage still
    expect(await stored(id)).toMatchObject({ active: false, nextDate: "2026-02-28" });
    expect(await rechnungen.runDueRecurring("2026-03-31", kleinunternehmerStand)).toMatchObject({ created: 0 });
  });

  it("weist unbekannte Vorlagen, unbekannte Felder und ungültige Werte ab", async () => {
    const id = await create();
    const unbekannt = "00000000-0000-4000-8000-000000000000";
    expect((await call(activateToken, "POST", aktivieren(unbekannt), {})).status).toBe(404);
    expect((await call(activateToken, "POST", pausieren(unbekannt))).status).toBe(404);
    expect((await call(activateToken, "POST", aktivieren(id), { mode: "senden" })).status).toBe(400);
    expect((await call(activateToken, "POST", aktivieren(id), { active: true })).status).toBe(400);
    expect((await call(activateToken, "POST", aktivieren(id), { nextDate: "2026-02-28" })).status).toBe(400);
    expect((await call(activateToken, "POST", aktivieren(id), { nachholen: "ja" })).status).toBe(400);
    expect(await stored(id)).toMatchObject({ active: false, nextDate: "2026-01-31" });
  });

  it("beschreibt beide Endpunkte in OpenAPI mit dem eigenen Recht und nennt den Versand an der Vorlage", () => {
    const doc = api.openApiDocument();
    // Die Einleitung nennt beide Rechte, über die gebucht wird, nicht nur rechnungen:festschreiben
    expect(doc.info.description).toContain("rechnungen:vorlagen-aktivieren");
    expect(doc.info.description).not.toContain("mit einer Ausnahme");
    expect(doc.paths[`${collection}/{id}/aktivieren`]).toMatchObject({
      post: {
        security: [{ token: ["rechnungen:vorlagen-aktivieren"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/RecurringInvoiceActivate" } } } },
        responses: {
          200: { content: { "application/json": { schema: { $ref: "#/components/schemas/RecurringInvoice" } } } },
          422: { description: expect.any(String) },
        },
      },
    });
    const pause = doc.paths[`${collection}/{id}/pausieren`]!.post!;
    expect(pause).toMatchObject({ security: [{ token: ["rechnungen:vorlagen-aktivieren"] }] });
    expect(pause).not.toHaveProperty("requestBody");
    expect(doc.components.schemas.RecurringInvoiceActivate).toMatchObject({ additionalProperties: false });
    expect(doc.components.schemas.RecurringInvoiceActivate).not.toHaveProperty("required");
    expect(doc.components.schemas.RecurringInvoice!.properties).toHaveProperty("sendByMail");
    expect(doc.components.schemas.RecurringInvoice!.properties).toHaveProperty("externalSource");
    expect(doc.components.schemas.RecurringInvoiceCreate!.properties).toHaveProperty("externalSource");
    expect(doc.components.schemas.RecurringInvoiceActivate!.properties).toHaveProperty("nachholen");
    expect(doc.paths[`${collection}/{id}/aktivieren`]!.post!.responses).toHaveProperty("403");
    // Ändern bleibt getrennt: PATCH kennt weiter weder Aktivierung noch Ablauf
    expect(doc.components.schemas.RecurringInvoicePatch).not.toHaveProperty("properties.active");
    expect(doc.components.schemas.RecurringInvoicePatch).not.toHaveProperty("properties.mode");
  });
});
