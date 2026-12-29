import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EnableBankingApiError, EnableBankingClient } from "./client.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
  redirect: RequestRedirect | undefined;
}

function setup(handler: (call: Call) => Response, sleeps: number[] = []) {
  const calls: Call[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = {
      method: init?.method ?? "GET",
      url: new URL(String(input)),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      redirect: init?.redirect,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  const client = new EnableBankingClient({
    applicationId: "app-123",
    privateKey,
    fetch: fetchFn,
    now: () => Date.UTC(2026, 9, 2, 12),
    sleep: async (ms) => void sleeps.push(ms),
  });
  return { client, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("EnableBankingClient", () => {
  it("signiert ein JWT mit RS256 und der Application ID als kid", () => {
    const { client } = setup(() => json({}));
    const [header, payload, signature] = client.token().split(".");
    expect(JSON.parse(Buffer.from(header!, "base64url").toString())).toEqual({ typ: "JWT", alg: "RS256", kid: "app-123" });
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString());
    expect(claims).toMatchObject({ iss: "enablebanking.com", aud: "api.enablebanking.com" });
    expect(claims.exp - claims.iat).toBe(3600);
    const valid = createVerify("RSA-SHA256").update(`${header}.${payload}`).verify(publicKey, Buffer.from(signature!, "base64url"));
    expect(valid).toBe(true);
    expect(client.token()).toBe(`${header}.${payload}.${signature}`);
  });

  const zustimmung = {
    aspsp: { name: "DKB", country: "DE" },
    validUntil: new Date("2027-01-01T00:00:00Z"),
    redirectUrl: "https://haben.example.de/bank/callback",
    state: "s",
    psuType: "personal",
  } as const;

  it.each(["javascript:alert(1)", "data:text/html,x", "http://bank.example/auth", "https://name:wort@bank.example/auth", "/auth", ""])(
    "gibt als Adresse der Zustimmung nur https ohne Zugangsdaten weiter, nicht %j",
    async (url) => {
      const { client } = setup(() => json({ url }));
      await expect(client.startAuthorization(zustimmung)).rejects.toThrow(EnableBankingApiError);
    },
  );

  it("folgt mit dem JWT keiner Weiterleitung", async () => {
    const { client, calls } = setup(() => json({ url: "https://bank.example/auth" }));
    await client.startAuthorization(zustimmung);
    await client.session("s1");
    expect(calls.map((call) => call.redirect)).toEqual(["error", "error"]);
  });

  it("listet Banken und startet die Zustimmung", async () => {
    const { client, calls } = setup((call) =>
      call.url.pathname === "/aspsps"
        ? json({ aspsps: [{ name: "DKB", country: "DE", logo: "https://x/dkb.png", maximum_consent_validity: 15552000, psu_types: ["personal", "business"] }] })
        : json({ url: "https://bank.example/auth?x=1", authorization_id: "a1" }),
    );
    const banks = await client.aspsps("DE");
    expect(banks.map((b) => b.name)).toEqual(["DKB"]);
    expect(calls[0]!.url.search).toBe("?country=DE");
    expect(calls[0]!.headers.authorization).toMatch(/^Bearer ey/);

    const auth = await client.startAuthorization({
      aspsp: { name: "DKB", country: "DE" },
      validUntil: new Date("2027-03-31T00:00:00Z"),
      redirectUrl: "https://haben.example/api/bank/callback",
      state: "s1",
      psuType: "business",
    });
    expect(auth.url).toBe("https://bank.example/auth?x=1");
    expect(calls[1]!.method).toBe("POST");
    expect(calls[1]!.body).toEqual({
      access: { valid_until: "2027-03-31T00:00:00.000Z" },
      aspsp: { name: "DKB", country: "DE" },
      state: "s1",
      redirect_url: "https://haben.example/api/bank/callback",
      psu_type: "business",
    });
  });

  it("holt alle Seiten der Umsätze über den continuation_key", async () => {
    const { client, calls } = setup((call) => {
      const key = call.url.searchParams.get("continuation_key");
      const tx = (id: string) => ({
        entry_reference: id,
        transaction_amount: { currency: "EUR", amount: "1.00" },
        credit_debit_indicator: "CRDT",
        status: "BOOK",
        booking_date: "2026-10-01",
      });
      return key ? json({ transactions: [tx("b")], continuation_key: null }) : json({ transactions: [tx("a")], continuation_key: "k2" });
    });
    const result = await client.transactions("uid-1", "2026-09-01", "2026-10-02");
    expect(result.map((t) => t.entry_reference)).toEqual(["a", "b"]);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url.pathname).toBe("/accounts/uid-1/transactions");
    expect(calls[0]!.url.searchParams.get("date_from")).toBe("2026-09-01");
    expect(calls[0]!.url.searchParams.get("date_to")).toBe("2026-10-02");
    expect(calls[1]!.url.searchParams.get("continuation_key")).toBe("k2");
  });

  it("meldet Fehler mit Status und Text der API", async () => {
    const { client } = setup(() => json({ message: "Session expired", code: 401 }, 401));
    const error = await client.balances("uid-1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EnableBankingApiError);
    expect((error as EnableBankingApiError).status).toBe(401);
    expect((error as Error).message).toBe("Zugriff abgelehnt: Session expired");
  });

  it.each([
    [
      "den Code aus dem Feld error",
      { code: 422, error: "WRONG_TRANSACTIONS_PERIOD", message: "Wrong transactions period requested" },
      "WRONG_TRANSACTIONS_PERIOD",
    ],
    ["keinen Code, wenn die Antwort keinen nennt", { code: 422, message: "Unprocessable Entity" }, null],
    ["keinen Code, wenn error kein Text ist", { error: { name: "WRONG_TRANSACTIONS_PERIOD" } }, null],
    ["keinen Code bei JSON ohne Objekt", null, null],
  ])("nennt am Fehler %s", async (_name, antwort, code) => {
    const { client } = setup(() => json(antwort, 422));
    await expect(client.transactions("uid-1", "2026-01-01")).rejects.toMatchObject({ status: 422, code });
  });

  it("nennt keinen Code, wenn die Antwort kein JSON ist oder keine kam", async () => {
    const { client } = setup(() => new Response("<html>Bad Gateway</html>", { status: 422 }));
    await expect(client.balances("uid-1")).rejects.toMatchObject({ status: 422, code: null, message: "HTTP 422: <html>Bad Gateway</html>" });
    const stumm = setup(() => {
      throw new TypeError("fetch failed");
    });
    await expect(stumm.client.balances("uid-1")).rejects.toMatchObject({ status: 0, code: null });
  });

  it.each([
    [
      "message und detail, wenn detail Text ist",
      { error: "ASPSP_ERROR", message: "Error interacting with ASPSP", detail: "Consent expired" },
      "Error interacting with ASPSP: Consent expired",
    ],
    ["nur message, wenn detail leer ist", { message: "Error interacting with ASPSP", detail: "" }, "Error interacting with ASPSP"],
    ["den Code, wenn message fehlt", { error: "ASPSP_ERROR" }, "ASPSP_ERROR"],
    ["sonst die ersten 300 Zeichen", { text: "x".repeat(500) }, `{"text":"${"x".repeat(291)}`],
  ])("meldet %s", async (_name, antwort, text) => {
    const { client } = setup(() => json(antwort, 400));
    const error = await client.balances("uid-1").catch((e: unknown) => e);
    expect((error as Error).message).toBe(`HTTP 400: ${text}`);
  });

  it("wiederholt lesende Abrufe bei 429/5xx mit Retry-After oder Backoff", async () => {
    const sleeps: number[] = [];
    const answers = [new Response("", { status: 429, headers: { "retry-after": "7" } }), new Response("", { status: 503 }), json({ balances: [] })];
    const { client, calls } = setup(() => answers.shift()!, sleeps);
    await expect(client.balances("uid-1")).resolves.toEqual([]);
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([7000, 2000]);

    const failing = setup(() => new Response("", { status: 502 }), []);
    await expect(failing.client.balances("uid-1")).rejects.toMatchObject({ status: 502 });
    expect(failing.calls).toHaveLength(4);
    const post = setup(() => new Response("", { status: 503 }), []);
    await expect(post.client.createSession("code")).rejects.toMatchObject({ status: 503 });
    expect(post.calls).toHaveLength(1);
  });

  it("nimmt eine abgelaufene Sitzung beim Löschen hin", async () => {
    const { client } = setup(() => json({ message: "not found" }, 404));
    await expect(client.deleteSession("s1")).resolves.toBeUndefined();
  });

  it("lässt NUL-Zeichen aus allen Texten weg, auch aus der Fehlermeldung, PostgreSQL speichert sie nicht", async () => {
    const umsatz = (nul: string) => ({
      entry_reference: `r${nul}1`,
      transaction_amount: { currency: "EUR", amount: "4.00" },
      credit_debit_indicator: "DBIT",
      creditor: { name: `Kiosk${nul}` },
      remittance_information: [`Zei${nul}tung`],
    });
    const { client } = setup(({ url }) =>
      json(
        url.pathname === "/sessions"
          ? { session_id: "s", accounts: [{ uid: "k", name: "Rück\u0000lage" }] }
          : url.pathname.endsWith("/transactions")
            ? { transactions: [umsatz("\u0000")] }
            : { message: "Bank\u0000 gestört" },
        url.pathname.endsWith("/balances") ? 400 : 200,
      ),
    );
    expect(await client.transactions("k", "2026-10-01")).toEqual([umsatz("")]);
    expect((await client.createSession("code")).accounts).toEqual([{ uid: "k", name: "Rücklage" }]);
    await expect(client.balances("k")).rejects.toThrow("HTTP 400: Bank gestört");
    // Auch, wenn die Antwort kein JSON ist
    await expect(setup(() => new Response("Stö\u0000rung", { status: 500 })).client.balances("k")).rejects.toThrow("HTTP 500: Störung");
  });

  it("lehnt eine Antwort ohne erwartete Felder ab", async () => {
    const { client } = setup(() => json({ nope: true }));
    await expect(client.createSession("code")).rejects.toThrow(/Unerwartete Antwort/);
  });
});
