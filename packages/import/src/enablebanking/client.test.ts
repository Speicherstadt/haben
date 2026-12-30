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

const SPAETER = " Versuche es später noch einmal.";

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

  it.each([
    [408, "ASPSP_TIMEOUT", "Die Bank antwortet gerade nicht (HTTP 408). Versuche es später noch einmal."],
    [400, "ASPSP_ERROR", "Die Bank meldet einen Fehler, meist eine vorübergehende Störung (HTTP 400). Versuche es später noch einmal."],
    [422, "WRONG_TRANSACTIONS_PERIOD", "Die Bank gibt Umsätze aus diesem Zeitraum nicht heraus (HTTP 422). Importiere die fehlenden Tage als Datei."],
    [429, "ASPSP_RATE_LIMIT_EXCEEDED", "Die Bank erlaubt gerade keine weiteren Abrufe (HTTP 429). Versuche es in etwa sechs Stunden noch einmal."],
    [401, "EXPIRED_SESSION", "Die Zustimmung bei der Bank gilt nicht mehr (HTTP 401)."],
    [401, "REVOKED_SESSION", "Die Zustimmung bei der Bank gilt nicht mehr (HTTP 401)."],
    [401, "CLOSED_SESSION", "Die Zustimmung bei der Bank gilt nicht mehr (HTTP 401)."],
    [403, "ASPSP_PSU_ACTION_REQUIRED", "Die Bank verlangt erst etwas von dir (HTTP 403). Sieh im Online-Banking nach, was offen ist."],
    [404, "ASPSP_ACCOUNT_NOT_ACCESSIBLE", "Dieses Konto gibt es bei der Bank nicht, oder du hast keinen Zugriff darauf (HTTP 404)."],
    [422, "REDIRECT_URI_NOT_ALLOWED", "In der Anwendung bei Enable Banking fehlt die Redirect URL von Haben (HTTP 422). Trage sie dort ein."],
    [403, "NO_ACCOUNTS_ADDED", "In der Anwendung bei Enable Banking ist noch kein Konto verknüpft (HTTP 403). Verknüpfe es dort im Kontrollzentrum."],
    [403, "UNAUTHORIZED_IP", "Enable Banking lässt die IP-Adresse deines Servers nicht zu (HTTP 403)."],
  ])("übersetzt %i mit dem Code %s", async (status, error, text) => {
    const { client } = setup(() => json({ code: status, error, message: "Text für Entwickler", detail: "noch mehr" }, status));
    await expect(client.balances("uid-1")).rejects.toMatchObject({ status, code: error, message: text });
  });

  it.each([
    [400, "Enable Banking hat die Anfrage abgelehnt", ""],
    [401, "Enable Banking lehnt den Zugang ab", ""],
    [403, "Enable Banking lehnt den Zugang ab", ""],
    [404, "Enable Banking hat die Anfrage abgelehnt", ""],
    [408, "Enable Banking antwortet gerade nicht", SPAETER],
    [422, "Enable Banking hat die Anfrage abgelehnt", ""],
    [429, "Zu viele Abrufe", SPAETER],
    [500, "Enable Banking hat gerade eine Störung", SPAETER],
    [502, "Enable Banking hat gerade eine Störung", SPAETER],
    [503, "Enable Banking hat gerade eine Störung", SPAETER],
  ])("übersetzt %i nach dem Status; ein unbekannter Code steht dahinter, der Text der Gegenstelle nie", async (status, grund, schritt) => {
    const meldung = async (antwort: () => Response) => {
      const error = await setup(antwort)
        .client.balances("uid-1")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(EnableBankingApiError);
      expect(error).toMatchObject({ status });
      return (error as Error).message;
    };
    expect(await meldung(() => json({ code: status, error: "NEUER_CODE", message: "Something went wrong" }, status))).toBe(
      `${grund} (HTTP ${status}, NEUER_CODE).${schritt}`,
    );
    // Ohne Code, mit Text oder etwas zu Langem statt des Codes, Fehlerseite eines Proxys, leer
    expect(await meldung(() => json({ code: status, message: "Something went wrong" }, status))).toBe(`${grund} (HTTP ${status}).${schritt}`);
    expect(await meldung(() => json({ error: "A".repeat(61) }, status))).toBe(`${grund} (HTTP ${status}).${schritt}`);
    expect(await meldung(() => json({ error: "<b>Bad Gateway</b>" }, status))).toBe(`${grund} (HTTP ${status}).${schritt}`);
    expect(await meldung(() => new Response("<html><body>Bad Gateway</body></html>", { status }))).toBe(`${grund} (HTTP ${status}).${schritt}`);
    expect(await meldung(() => new Response(null, { status }))).toBe(`${grund} (HTTP ${status}).${schritt}`);
  });

  it("hält den Namen einer Eigenschaft jedes Objekts nicht für einen bekannten Code", async () => {
    const { client } = setup(() => json({ error: "constructor" }, 400));
    await expect(client.balances("uid-1")).rejects.toThrow(/^Enable Banking hat die Anfrage abgelehnt \(HTTP 400\)\.$/);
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
    await expect(client.balances("uid-1")).rejects.toMatchObject({ status: 422, code: null });
    const stumm = setup(() => {
      throw new TypeError("fetch failed");
    });
    await expect(stumm.client.balances("uid-1")).rejects.toMatchObject({ status: 0, code: null });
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
            : { error: "ASPSP\u0000_ERROR", message: "Bank\u0000 gestört" },
        url.pathname.endsWith("/balances") ? 400 : 200,
      ),
    );
    expect(await client.transactions("k", "2026-10-01")).toEqual([umsatz("")]);
    expect((await client.createSession("code")).accounts).toEqual([{ uid: "k", name: "Rücklage" }]);
    await expect(client.balances("k")).rejects.toThrow(/^[^\0]+\(HTTP 400\)\.$/);
  });

  it("lehnt eine Antwort ohne erwartete Felder ab", async () => {
    const { client } = setup(() => json({ nope: true }));
    await expect(client.createSession("code")).rejects.toThrow(/Unerwartete Antwort/);
  });
});
