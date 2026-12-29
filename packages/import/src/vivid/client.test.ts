import { createServer, type RequestListener, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { VividApiError, vividClient, vividZugangAbgelehnt } from "./client.ts";

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  redirect: RequestRedirect | undefined;
}

function setup(handler: (call: Call, index: number) => Response, sleeps: number[] = []) {
  const calls: Call[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = {
      method: init?.method ?? "GET",
      url: String(input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: JSON.parse(String(init?.body)),
      redirect: init?.redirect,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as typeof fetch;
  const client = vividClient({
    apiKey: " vivid_sk_v1_geheim ",
    fetch: fetchFn,
    now: () => Date.UTC(2026, 10, 18, 12),
    sleep: async (ms) => void sleeps.push(ms),
  });
  return { client, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const fehler = (status: number, code: string) => json({ trace_id: "t-1", errors: [{ code, message: "text für Menschen" }] }, status);

/** Client gegen einen echten Server: Nur so zeigt sich, was `fetch` bei einer halben Antwort tut */
async function mitServer(vivid: RequestListener, timeoutMs = 500) {
  const anfragen: (string | undefined)[] = [];
  const server = createServer((anfrage, antwort) => {
    anfragen.push(anfrage.url);
    vivid(anfrage, antwort);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const schliessen = () => {
    server.closeAllConnections();
    server.close();
  };
  return { client: vividClient({ apiKey: "k", baseUrl, timeoutMs, sleep: async () => {} }), anfragen, schliessen };
}

const halbeAntwort = (antwort: ServerResponse, status = 200) =>
  void antwort.writeHead(status, { "content-type": "application/json" }).write(status === 200 ? '{"accounts":[' : '{"errors":[');

const tx = (id: string) => ({ id, account_id: "acc-1", amount: "-1.00", currency: "EUR", state: "completed", show_at: "2026-11-01T10:00:00Z" });

describe("vividClient", () => {
  it("schickt den Schlüssel ohne Bearer und jeden Aufruf als POST mit JSON", async () => {
    const { client, calls } = setup(() => json({ status: "ok" }));
    await client.ping();
    expect(calls).toEqual([
      {
        method: "POST",
        url: "https://api.prime.vivid.money/sme-integration/api/v1/ping",
        headers: expect.objectContaining({ authorization: "vivid_sk_v1_geheim", "content-type": "application/json" }),
        body: {},
        redirect: "error",
      },
    ]);
  });

  it("folgt next_cursor mit denselben Filtern, auch über eine leere Seite hinweg, bis er fehlt", async () => {
    const pages = [
      { transactions: [tx("a"), tx("b")], next_cursor: "c1" },
      { transactions: [], next_cursor: "c2" },
      { transactions: [tx("c")], next_cursor: null },
    ];
    const { client, calls } = setup((_, i) => json(pages[i]));
    const result = await client.transactions("acc-1");
    expect(result.map((t) => t.id)).toEqual(["a", "b", "c"]);
    expect(calls.map((c) => c.body)).toEqual([
      { account_ids: ["acc-1"], limit: 500 },
      { account_ids: ["acc-1"], limit: 500, cursor: "c1" },
      { account_ids: ["acc-1"], limit: 500, cursor: "c2" },
    ]);
    expect(calls[0]!.url).toBe("https://api.prime.vivid.money/sme-integration/api/v1/transactions/list");
  });

  it("wartet bei 429 die Zeit aus Retry-After und versucht es erneut", async () => {
    const sleeps: number[] = [];
    const { client, calls } = setup(
      (_, i) => (i === 0 ? json({ errors: [{ code: "rate_limited" }] }, 429, { "retry-after": "7" }) : json({ accounts: [] })),
      sleeps,
    );
    expect(await client.accounts()).toEqual([]);
    expect(calls).toHaveLength(2);
    // Auch geschlossene Konten: dort kann noch eine Vormerkung gebucht werden
    expect(calls[1]!.body).toEqual({ include_closed: true });
    expect(sleeps).toEqual([7000]);
  });

  it("wiederholt einen abgelaufenen Schlüssel nicht und meldet ihn in Klartext", async () => {
    const { client, calls } = setup(() => fehler(401, "key_expired"));
    const error = await client.accounts().catch((e: unknown) => e);
    expect(calls).toHaveLength(1);
    expect(error).toBeInstanceOf(VividApiError);
    expect(error).toMatchObject({ status: 401, code: "key_expired", message: "Der API-Schlüssel ist abgelaufen. Bitte in Vivid einen neuen anlegen." });
    expect(vividZugangAbgelehnt(error)).toBe(true);
  });

  it("meldet ein fehlendes Recht als abgelehnten Zugang, einen Serverfehler nicht", async () => {
    const scope = await setup(() => fehler(403, "scope_denied"))
      .client.transactions("acc-1")
      .catch((e: unknown) => e);
    expect(scope).toMatchObject({ message: "Dem API-Schlüssel fehlt ein Recht (accounts:read und transactions:read)." });
    expect(vividZugangAbgelehnt(scope)).toBe(true);
    const server = await setup(() => fehler(500, "internal_error"))
      .client.ping()
      .catch((e: unknown) => e);
    expect(server).toMatchObject({ status: 500, message: "Vivid hat gerade eine Störung (HTTP 500, internal_error). Versuche es später noch einmal." });
    expect(vividZugangAbgelehnt(server)).toBe(false);
  });

  it("nennt die Meldung von Vivid nicht, sie kann den Schlüssel oder Daten enthalten", async () => {
    const error = await setup(() => json({ errors: [{ code: "invalid_request", message: "account_ids[0] must be a UUID" }] }, 400))
      .client.transactions("x")
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ message: "Vivid hat die Anfrage abgelehnt (HTTP 400, invalid_request)." });
  });

  it("lehnt eine Antwort ohne Liste der Umsätze nicht ab, eine mit kaputtem Umsatz schon", async () => {
    expect(await setup(() => json({ next_cursor: null })).client.transactions("acc-1")).toEqual([]);
    const error = await setup(() => json({ transactions: [{ id: "a" }], next_cursor: null }))
      .client.transactions("acc-1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VividApiError);
  });

  it("lässt NUL-Zeichen aus allen Texten weg, auch aus dem Fehlercode, PostgreSQL speichert sie nicht", async () => {
    const umsatz = { ...tx("a"), merchant: { name: "Kaf\u0000fee", city: null, country: "DE\u0000" } };
    const { client } = setup(({ url }) =>
      json(url.endsWith("/transactions/list") ? { transactions: [umsatz] } : { accounts: [{ id: "k", name: "Rück\u0000lage" }] }),
    );
    expect(await client.transactions("acc-1")).toEqual([{ ...tx("a"), merchant: { name: "Kaffee", city: null, country: "DE" } }]);
    expect(await client.accounts()).toEqual([{ id: "k", name: "Rücklage" }]);
    const abgelehnt = setup(() => fehler(400, "neu\u0000er_code")).client.ping();
    await expect(abgelehnt).rejects.toThrow("Vivid hat die Anfrage abgelehnt (HTTP 400, neuer_code).");
  });

  it.each<[string, RequestListener]>([
    ["gar nicht antwortet", () => {}],
    ["mitten in der Antwort verstummt", (_, antwort) => halbeAntwort(antwort)],
  ])("gibt nach der Zeitgrenze auf, wenn Vivid %s, und wiederholt die Anfrage nicht", async (_, vivid) => {
    const { client, anfragen, schliessen } = await mitServer(vivid);
    const error = await client.accounts().catch((e: unknown) => e);
    schliessen();
    expect(error).toBeInstanceOf(VividApiError);
    expect(error).toMatchObject({ status: 0, message: "Vivid antwortet nicht. Versuche es später noch einmal." });
    // Unter Last kann die Zeit schon ablaufen, bevor die Anfrage ankommt
    expect(anfragen.length).toBeLessThanOrEqual(1);
  });

  it("wiederholt eine Anfrage, deren Verbindung mitten in der Antwort abreißt", async () => {
    const { client, anfragen, schliessen } = await mitServer((_, antwort) => {
      if (anfragen.length > 1) return void antwort.end('{"accounts":[{"id":"k"}]}');
      halbeAntwort(antwort);
      setTimeout(() => antwort.destroy(), 20);
    }, 10_000);
    const accounts = await client.accounts().finally(schliessen);
    expect(accounts).toEqual([{ id: "k" }]);
    expect(anfragen).toHaveLength(2);
  });

  it.each<[string, RequestListener]>([
    ["ausbleibt", (_, antwort) => halbeAntwort(antwort, 401)],
    [
      "abreißt",
      (_, antwort) => {
        halbeAntwort(antwort, 401);
        setTimeout(() => antwort.destroy(), 20);
      },
    ],
  ])("meldet einen abgelehnten Schlüssel auch, wenn der Text der Fehlerantwort %s", async (_, vivid) => {
    // Länger als sonst: Läuft die Zeit unter Last schon vor dem Kopf der Antwort ab, gibt es keinen Status
    const { client, anfragen, schliessen } = await mitServer(vivid, 2_000);
    const error = await client.accounts().catch((e: unknown) => e);
    schliessen();
    expect(error).toMatchObject({ status: 401, message: "Vivid hat die Anfrage abgelehnt (HTTP 401)." });
    expect(vividZugangAbgelehnt(error)).toBe(true);
    expect(anfragen).toHaveLength(1);
  });

  it("begrenzt eine Anfrage ohne eigene Vorgabe auf 30 Sekunden", async () => {
    const zeitgrenze = vi.spyOn(AbortSignal, "timeout");
    await setup(() => json({})).client.ping();
    const aufrufe = [...zeitgrenze.mock.calls];
    zeitgrenze.mockRestore();
    expect(aufrufe).toEqual([[30_000]]);
  });

  it("gibt bei einem Netzwerkfehler nach drei Wiederholungen auf, nach 1, 2 und 4 Sekunden", async () => {
    const sleeps: number[] = [];
    const { client, calls } = setup(() => {
      throw new TypeError("fetch failed");
    }, sleeps);
    await expect(client.ping()).rejects.toMatchObject({ status: 0, message: "Vivid nicht erreichbar: fetch failed" });
    expect(calls).toHaveLength(4);
    expect(sleeps).toEqual([1000, 2000, 4000]);
  });

  it("verlangt einen Schlüssel", () => {
    expect(() => vividClient({ apiKey: "  " })).toThrow("API-Schlüssel fehlt");
  });
});
