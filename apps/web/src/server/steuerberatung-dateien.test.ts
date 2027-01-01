import { beforeEach, describe, expect, it, vi } from "vitest";

/* Was die Dateien der Steuerberatung enthalten dürfen, gibt die Route je Rolle an die Module weiter */

const pruefeZugriff = vi.hoisted(() => vi.fn());
const loadInvoiceAttachment = vi.hoisted(() => vi.fn(async (_id: string, _nur?: string) => null));
const exportYear = vi.hoisted(() => vi.fn(async function* (_jahr: number, _now: Date, _fehlend: string[], _leser?: string) {}));
vi.mock("./rollen.ts", () => ({ pruefeZugriff }));
vi.mock("./modules/rechnungen/index.ts", () => ({ loadInvoiceAttachment }));
vi.mock("./modules/archiv/index.ts", () => ({ exportYear, exportFilename: () => "Haben.zip", toReadableStream: () => null }));
vi.mock("./env.ts", () => ({ env: () => ({}) }));

const { Route: anhang } = await import("../routes/api/rechnungsanhang/$id.ts");
const { Route: archiv } = await import("../routes/api/export/$jahr.ts");

type Get = { handlers: { GET: (ctx: { request: Request; params: Record<string, string> }) => Promise<Response> } };
const get = (route: { options: { server?: unknown } }, params: Record<string, string>) =>
  (route.options.server as Get).handlers.GET({ request: new Request("http://localhost:3000/"), params });

describe("Dateien je Rolle", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["inhaber", undefined],
    ["vertrieb", "entwuerfe"],
    ["steuerberatung", "festgeschriebene"],
  ])("Anhang einer Rechnung für %s", async (role, nur) => {
    pruefeZugriff.mockResolvedValue({ id: "u", role });
    expect((await get(anhang, { id: "6f1c1f0e-0000-4000-8000-000000000001" })).status).toBe(404);
    expect(loadInvoiceAttachment.mock.calls[0]![1]).toBe(nur);
  });

  it.each(["inhaber", "steuerberatung"])("Jahresarchiv für %s", async (role) => {
    pruefeZugriff.mockResolvedValue({ id: "u", role });
    expect((await get(archiv, { jahr: "2026" })).status).toBe(200);
    expect(exportYear.mock.calls[0]![3]).toBe(role);
  });
});
