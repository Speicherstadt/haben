import type postgres from "postgres";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { setupTestDb } from "../../test-db.ts";

/*
 * Umgebung der Tests zum Aktivieren und Pausieren von Vorlagen über die REST-API (#3559): Inhaber, Firma
 * (Kleinunternehmer), Tokens zum Anlegen, Bearbeiten, Lesen und, für die Quelle der Abo-Plattform, zum Aktivieren, zwei
 * Kunden und eine erste Vorlage mit der Quelle. Heute ist der 20.01.2026: Termine ab dem 31.01. liegen in der Zukunft,
 * frühere sind verpasst.
 */

type Scope = import("../mcp/index.ts").TokenScope;

export const actor = "test-user";
export const collection = "/rechnungen/wiederkehrend";
export const path = (id: string) => `${collection}/${id}`;
export const aktivieren = (id: string) => `${path(id)}/aktivieren`;
export const pausieren = (id: string) => `${path(id)}/pausieren`;
/** Quelle der Abo-Plattform: Vorlagen tragen sie als externalSource, das Token zum Aktivieren gilt nur für sie */
export const quelle = "abo-plattform";

export interface Umgebung {
  sql: postgres.Sql;
  api: typeof import("./index.ts");
  mcp: typeof import("../mcp/index.ts");
  rechnungen: typeof import("../rechnungen/index.ts");
  createToken: string;
  editToken: string;
  activateToken: string;
  readToken: string;
  contactId: string;
  contactWithMail: string;
}

/** Hooks für eine describe-Gruppe und die Aufrufe, die alle Tests brauchen */
export function umgebung() {
  const u = {} as Umgebung;

  function call(token: string, method: string, requestPath: string, body?: object) {
    return u.api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${requestPath}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  async function create(overrides: object = {}) {
    const response = await call(u.createToken, "POST", collection, {
      name: "Abo",
      contactId: u.contactId,
      nextDate: "2026-01-31",
      recurrence: "P1M",
      lines: [{ description: "Abo {monat} {jahr}", quantity: 1000, unit: "Stk.", unitPrice: 5000, taxRate: 0 }],
      externalSource: quelle,
      ...overrides,
    });
    expect(response.status).toBe(201);
    return (await response.json()).id as string;
  }

  const stored = async (id: string) => (await u.rechnungen.getRecurring(id))!.recurring;
  const audits = (id: string) =>
    u.sql`select actor from audit_log where table_name = 'recurring_invoices' and action = 'UPDATE' and new_value->>'id' = ${id} order by seq`;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-20T12:00:00Z") });
    u.sql = await setupTestDb();
    await u.sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    await u.sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', true)`;
    u.api = await import("./index.ts");
    u.mcp = await import("../mcp/index.ts");
    u.rechnungen = await import("../rechnungen/index.ts");
    await u.mcp.setMcpEnabled(actor, true);
    const token = async (scopes: Scope[]) => (await u.mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes }, new Date(), actor)).token;
    u.createToken = await token(["kontakte:schreiben", "rechnungen:vorlagen-anlegen"]);
    u.editToken = await token(["rechnungen:vorlagen-bearbeiten"]);
    u.readToken = await token(["rechnungen:lesen"]);
    const adresse = { strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg" };
    u.contactId = (await (await call(u.createToken, "POST", "/kontakte", { name: "Kunde ohne Adresse", ...adresse })).json()).id;
    u.contactWithMail = (
      await (await call(u.createToken, "POST", "/kontakte", { name: "Kunde mit Adresse", email: "kunde@example.com", ...adresse })).json()
    ).id;
    // Die Quelle gibt es erst, wenn der Dienst eine Vorlage mit ihr angelegt hat
    await create();
    u.activateToken = (
      await u.mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes: ["rechnungen:vorlagen-aktivieren"], finalizeSource: quelle }, new Date(), actor)
    ).token;
  }, 30_000);

  afterAll(async () => {
    vi.useRealTimers();
    await u.sql?.end();
  });

  return { u, call, create, stored, audits };
}
