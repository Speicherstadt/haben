import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeseAnfrage } from "../../lese-route.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

vi.mock("../../rollen.ts", () => ({ pruefeZugriff: async () => ({ role: "inhaber" }) }));

describe.skipIf(!testDatabaseUrl)("Dateiname beim Rechnungsdownload (Postgres)", () => {
  let sql: postgres.Sql;
  let id: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    const [rechnung] = await sql<{ id: string }[]>`
      insert into invoices (status, locked_at, issue_date, due_date, number, language, variant, format, pdf, xml)
      values ('final', now(), '2026-09-01', '2026-09-15', 'RE/2026/42', 'en', 'abschlag', 'xrechnung-ubl', '%PDF-', '<Invoice/>')
      returning id`;
    id = rechnung!.id;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it.each([
    ["pdf", "Partial-invoice-RE-2026-42.pdf"],
    ["xml", "Partial-invoice-RE-2026-42-ubl.xml"],
  ])("liefert %s mit Belegart und bereinigter Nummer im Download-Header", async (datei, name) => {
    const { Route } = await import("../../../routes/api/rechnung/$id.$datei.ts");
    const { handlers } = Route.options.server as { handlers: { GET: (args: LeseAnfrage<"id" | "datei">) => Promise<Response> } };
    const request = new Request(`http://localhost/api/rechnung/${id}/${datei}?download`);
    const response = await handlers.GET({ request, params: { id, datei } });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe(`attachment; filename*=UTF-8''${name}`);
  });
});
