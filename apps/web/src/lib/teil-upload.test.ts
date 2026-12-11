import { afterEach, expect, it, vi } from "vitest";
import { createSsoFetch, merkeSsoKonto, vergissSsoKonto } from "./sso-erneuerung.ts";
import { teilUploadMiddleware } from "./teil-upload.ts";

const transportMitSso = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("./sso-erneuerung.ts", async (original) => ({ ...(await original<typeof import("./sso-erneuerung.ts")>()), ssoFetch: transportMitSso }));

afterEach(() => {
  vergissSsoKonto();
  vi.unstubAllGlobals();
  transportMitSso.mockReset();
});

it.each([1, 2])("erneuert eine abgelaufene SSO-Sitzung vor dem Upload von %i Dateien", async (anzahl) => {
  let angemeldet = false;
  merkeSsoKonto({ id: "inhaber", role: "inhaber", ssoExpiresAt: Date.now() - 1000 });
  const transport: typeof fetch = async (_input, init) => {
    if (!angemeldet) return new Response("Nicht angemeldet", { status: 401 });
    if (init?.method === "PUT") return new Response(null, { status: 204 });
    return Response.json({ id: "380b49f2-645f-40a9-bc4f-cb49fa615368" });
  };
  vi.stubGlobal("fetch", transport);
  const senden = createSsoFetch(transport, async () => {
    angemeldet = true;
    merkeSsoKonto({ id: "inhaber", role: "inhaber", ssoExpiresAt: Date.now() + 60_000 });
    return { ok: true };
  });
  transportMitSso.mockImplementation(senden);
  const form = new FormData();
  for (let i = 0; i < anzahl; i++) form.append("files", new File([`Beleg ${i}`], `beleg-${i}.pdf`));
  const client = teilUploadMiddleware.options.client as unknown as (args: { data: FormData; next: () => Promise<Response> }) => Promise<Response>;
  await expect(client({ data: form, next: () => senden("https://haben.example/_serverFn/upload", { method: "POST", body: form }) })).resolves.toHaveProperty(
    "status",
    200,
  );
});
