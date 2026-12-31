import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pdfFehlerMiddleware } from "../../pdf-fehler.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { DocumentInput } from "./beleg-schema.ts";

/*
 * Abruf des Bewirtungsbelegs, wenn der Speicher nicht reicht. Er hat einen eigenen Render-Prozess neben satz.ts. Der
 * Messwert kommt aus dem Test. Alle Daten sind erfunden.
 */

const GB = 1024 * 1024 * 1024;
// Anfangs 0: Auch der Prozess, der den Beleg beim Hochladen liest, misst hier
const speicher = vi.hoisted(() => vi.fn(async () => 0));
vi.mock("@haben/dokumente/prozess-speicher", () => ({ belegterSpeicher: speicher }));
vi.mock("../../auth.ts", () => ({
  auth: () => ({
    api: {
      getSession: async () => ({
        session: { createdAt: new Date() },
        user: { id: "test-user", name: "Max Mustermann", email: "max@example.com", role: "inhaber" },
      }),
    },
  }),
}));

/** Ein roter Punkt */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("Abruf des Bewirtungsbelegs (Postgres)", () => {
  let sql: postgres.Sql;
  let id: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    await leeren(sql)`truncate audit_log, audit_chain, seals, document_hospitality, document_splits, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Mustermann IT', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03', false)`;
    await sql`insert into "user" (id, name, email, email_verified, created_at, updated_at) values (${actor}, 'Max Mustermann', 'max@example.com', true, now(), now())
      on conflict (id) do nothing`;
    const belege = await import("./index.ts");
    ({ id } = await belege.uploadDocument(actor, { bytes: PNG, filename: "rechnung.png" }));
    await belege.updateDocument(actor, id, {
      supplierName: "Gasthaus Zur Linde",
      supplierUstId: "",
      invoiceNumber: "2026-1187",
      documentDate: "2026-09-10",
      dueDate: null,
      payment: "bank",
      note: "",
      amounts: [],
      positions: [{ category: "bewirtung", taxRate: 1900, net: 7_000, description: "Speisen" }],
    } as unknown as DocumentInput);
    const version = (await belege.getDocument(id))!.document.updatedAt.toISOString();
    const angaben = { occasion: "Projektstart", participants: ["Max Mustermann", "Erika Beispiel"], place: "Gasthaus Zur Linde", day: "2026-09-10" };
    await belege.confirmHospitality(actor, id, { ...angaben, version, gesehen: null });
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  const log: string[] = [];
  beforeEach(() => {
    log.length = 0;
    for (const art of ["warn", "error"] as const) vi.spyOn(console, art).mockImplementation((...args: unknown[]) => void log.push(args.map(String).join(" ")));
  });
  afterEach(() => vi.restoreAllMocks());

  async function abruf(): Promise<Response> {
    const { Route } = await import("../../../routes/api/bewirtungsbeleg/$id.ts");
    const { GET } = (Route.options.server as unknown as { handlers: { GET: (a: unknown) => Promise<Response> } }).handlers;
    const next = () => GET({ request: new Request(`http://localhost/api/bewirtungsbeleg/${id}`), params: { id } });
    return (await pdfFehlerMiddleware.options.server!({ next } as never)) as unknown as Response;
  }

  it("steht im Log, wenn er nicht entstand", async () => {
    speicher.mockResolvedValue(3 * GB);
    expect((await abruf()).status).toBe(422);
    expect(log).toEqual([expect.stringMatching(/Bewirtungsbeleg/)]);
  }, 60_000);

  it("nennt in der Antwort das Dokument, das nicht entstand", async () => {
    speicher.mockResolvedValue(3 * GB);
    expect(await (await abruf()).text()).toMatch(/Bewirtungsbeleg/);
  }, 60_000);

  // Zuletzt: Der warme Prozess setzt das Blatt schneller, als Haben den Speicher misst
  it("liefert sonst das PDF", async () => {
    speicher.mockResolvedValue(0.1 * GB);
    const antwort = await abruf();
    expect([antwort.status, antwort.headers.get("content-type")]).toEqual([200, "application/pdf"]);
  }, 60_000);
});
