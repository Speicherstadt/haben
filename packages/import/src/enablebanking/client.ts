import { createSign } from "node:crypto";
import { z } from "zod";
import { fetchWithTimeout, isTimeout, noAnswerText } from "../fetch-timeout.ts";
import { backoff, parseRetryAfter, RETRY_STATUSES } from "../retry.ts";
import { withoutNul } from "../text.ts";

export const ENABLE_BANKING_DEFAULT_BASE_URL = "https://api.enablebanking.com";

/** Fehler beim Zugriff auf die Enable-Banking-API */
export class EnableBankingApiError extends Error {
  /** HTTP-Status; 0, wenn keiner vorliegt (Netzwerkfehler, Zeitgrenze) */
  readonly status: number;
  /** Fehlercode aus dem Feld `error` (ErrorCode, https://enablebanking.com/docs/api/reference/); null, wenn die Antwort keinen nennt */
  readonly code: string | null;
  readonly path: string;
  constructor(message: string, status: number, path: string, options: { cause?: unknown; code?: string | null } = {}) {
    super(message, options);
    this.name = "EnableBankingApiError";
    this.status = status;
    this.code = options.code ?? null;
    this.path = path;
  }
}

export interface EnableBankingClientOptions {
  /** Application ID aus dem Enable-Banking-Kontrollzentrum; zugleich `kid` des JWT */
  applicationId: string;
  /** Privater RSA-Schlüssel der Anwendung (PEM) */
  privateKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  now?: () => number;
  /** Für Tests injizierbar; Standard setTimeout */
  sleep?: (ms: number) => Promise<void>;
  /** Für Tests kürzer; Standard `REQUEST_TIMEOUT_MS` */
  timeoutMs?: number;
}

const aspspSchema = z.looseObject({
  name: z.string(),
  country: z.string(),
  logo: z.string().optional(),
  bic: z.string().optional(),
  maximum_consent_validity: z.number().optional(),
  psu_types: z.array(z.string()).optional(),
  beta: z.boolean().optional(),
});
export type Aspsp = z.infer<typeof aspspSchema>;

const authSchema = z.looseObject({ url: z.string(), authorization_id: z.string().optional() });

const accountSchema = z.looseObject({
  uid: z.string(),
  account_id: z.looseObject({ iban: z.string().nullish() }).nullish(),
  /** Kennung des Kontos über Sitzungen hinweg; `entry_reference` ist je Hash eindeutig (API-Referenz, AccountResource) */
  identification_hash: z.string().nullish(),
  name: z.string().nullish(),
  details: z.string().nullish(),
  product: z.string().nullish(),
  currency: z.string().nullish(),
});
export type EbAccount = z.infer<typeof accountSchema>;

const sessionSchema = z.looseObject({
  session_id: z.string(),
  accounts: z.array(accountSchema).default([]),
  aspsp: z.looseObject({ name: z.string(), country: z.string() }).optional(),
  access: z.looseObject({ valid_until: z.string() }).optional(),
});
export type EbSession = z.infer<typeof sessionSchema>;

const sessionStatusSchema = z.looseObject({
  status: z.string().optional(),
  access: z.looseObject({ valid_until: z.string() }).optional(),
});

const partySchema = z.looseObject({ name: z.string().nullish() }).nullish();
const partyAccountSchema = z.looseObject({ iban: z.string().nullish() }).nullish();

const transactionSchema = z.looseObject({
  entry_reference: z.string().nullish(),
  transaction_id: z.string().nullish(),
  transaction_amount: z.looseObject({ currency: z.string(), amount: z.string() }),
  credit_debit_indicator: z.enum(["CRDT", "DBIT"]),
  status: z.string().nullish(),
  booking_date: z.string().nullish(),
  value_date: z.string().nullish(),
  transaction_date: z.string().nullish(),
  creditor: partySchema,
  creditor_account: partyAccountSchema,
  debtor: partySchema,
  debtor_account: partyAccountSchema,
  remittance_information: z.array(z.string()).nullish(),
  bank_transaction_code: z.looseObject({ description: z.string().nullish(), code: z.string().nullish() }).nullish(),
  note: z.string().nullish(),
});
export type EbTransaction = z.infer<typeof transactionSchema>;

const transactionsPageSchema = z.looseObject({
  transactions: z.array(transactionSchema).default([]),
  continuation_key: z.string().nullish(),
});

const balanceSchema = z.looseObject({
  name: z.string().nullish(),
  balance_amount: z.looseObject({ currency: z.string(), amount: z.string() }),
  balance_type: z.string().nullish(),
  reference_date: z.string().nullish(),
});
export type EbBalance = z.infer<typeof balanceSchema>;

/** Schutz gegen eine Endlosschleife, falls die Bank immer einen continuation_key liefert */
const MAX_PAGES = 500;
/** Wiederholungen lesender Abrufe bei 429/502/503/504 und Netzwerkfehlern */
const MAX_RETRIES = 3;
/**
 * Länger als bei anderen Anbietern: Umsätze und Salden holt Enable Banking erst während der Anfrage bei der Bank. Bleibt sie stumm,
 * meldet es das selbst (408, ASPSP_TIMEOUT), nennt aber nicht, nach welcher Zeit (https://enablebanking.com/docs/api/reference/)
 */
const REQUEST_TIMEOUT_MS = 120_000;

const base64url = (input: string | Buffer) => Buffer.from(input).toString("base64url");

/**
 * Client für die Enable-Banking-API (PSD2-Kontozugriff). Jeder Request trägt ein mit dem
 * Anwendungsschlüssel signiertes JWT (RS256), das eine Stunde gilt und wiederverwendet wird.
 */
export class EnableBankingClient {
  readonly #applicationId: string;
  readonly #privateKey: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #timeoutMs: number;
  #token: { value: string; expires: number } | null = null;

  constructor(options: EnableBankingClientOptions) {
    if (!options.applicationId.trim()) throw new Error("Application ID fehlt");
    if (!options.privateKey.includes("PRIVATE KEY")) throw new Error("Privater Schlüssel (PEM) fehlt");
    this.#applicationId = options.applicationId.trim();
    this.#privateKey = options.privateKey;
    this.#baseUrl = (options.baseUrl ?? ENABLE_BANKING_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.#now = options.now ?? Date.now;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  /** JWT für die Authentifizierung gegenüber Enable Banking */
  token(): string {
    const now = Math.floor(this.#now() / 1000);
    if (this.#token && this.#token.expires - 60 > now) return this.#token.value;
    const header = base64url(JSON.stringify({ typ: "JWT", alg: "RS256", kid: this.#applicationId }));
    const expires = now + 3600;
    const payload = base64url(JSON.stringify({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: expires }));
    const signature = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(this.#privateKey);
    this.#token = { value: `${header}.${payload}.${base64url(signature)}`, expires };
    return this.#token.value;
  }

  /** Banken eines Landes */
  async aspsps(country: string): Promise<Aspsp[]> {
    const result = await this.#json("GET", `/aspsps?country=${encodeURIComponent(country)}`, z.looseObject({ aspsps: z.array(aspspSchema) }));
    return result.aspsps;
  }

  /** Startet die Zustimmung bei der Bank; liefert die Adresse, zu der der Nutzer weitergeleitet wird. */
  async startAuthorization(input: {
    aspsp: { name: string; country: string };
    validUntil: Date;
    redirectUrl: string;
    state: string;
    psuType: "personal" | "business";
  }): Promise<{ url: string }> {
    const result = await this.#json("POST", "/auth", authSchema, {
      access: { valid_until: input.validUntil.toISOString() },
      aspsp: input.aspsp,
      state: input.state,
      redirect_url: input.redirectUrl,
      psu_type: input.psuType,
    });
    if (!this.#zustimmungsadresse(result.url)) throw new EnableBankingApiError("Die Adresse zur Zustimmung ist keine https-Adresse", 200, "/auth");
    return result;
  }

  /** Der Browser wechselt in der angemeldeten Seite dorthin: nur https ohne Zugangsdaten, im Test auch die nachgebaute API (baseUrl) */
  #zustimmungsadresse(value: string): boolean {
    const url = URL.parse(value);
    if (!url || url.username || url.password) return false;
    return url.protocol === "https:" || url.origin === new URL(this.#baseUrl).origin;
  }

  /** Tauscht den Code aus der Rückleitung gegen eine Sitzung mit den freigegebenen Konten. */
  async createSession(code: string): Promise<EbSession> {
    return this.#json("POST", "/sessions", sessionSchema, { code });
  }

  async session(sessionId: string): Promise<z.infer<typeof sessionStatusSchema>> {
    return this.#json("GET", `/sessions/${encodeURIComponent(sessionId)}`, sessionStatusSchema);
  }

  /** Widerruft die Sitzung; eine schon abgelaufene Sitzung ist kein Fehler. */
  async deleteSession(sessionId: string): Promise<void> {
    try {
      await this.#request("DELETE", `/sessions/${encodeURIComponent(sessionId)}`);
    } catch (error) {
      if (error instanceof EnableBankingApiError && (error.status === 404 || error.status === 401)) return;
      throw error;
    }
  }

  /** Alle Umsätze im Zeitraum (YYYY-MM-DD), über alle Seiten */
  async transactions(accountUid: string, dateFrom: string, dateTo?: string): Promise<EbTransaction[]> {
    const all: EbTransaction[] = [];
    let continuationKey: string | null | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({ date_from: dateFrom });
      if (dateTo) query.set("date_to", dateTo);
      if (continuationKey) query.set("continuation_key", continuationKey);
      const result = await this.#json("GET", `/accounts/${encodeURIComponent(accountUid)}/transactions?${query}`, transactionsPageSchema);
      all.push(...result.transactions);
      continuationKey = result.continuation_key;
      if (!continuationKey) return all;
    }
    throw new EnableBankingApiError("Zu viele Seiten beim Abruf der Umsätze", 0, `/accounts/${accountUid}/transactions`);
  }

  /** Angaben zum Konto, darunter `identification_hash` für Verbindungen, die ihn noch nicht gespeichert haben */
  async accountDetails(accountUid: string): Promise<EbAccount> {
    return this.#json("GET", `/accounts/${encodeURIComponent(accountUid)}/details`, accountSchema);
  }

  async balances(accountUid: string): Promise<EbBalance[]> {
    const result = await this.#json(
      "GET",
      `/accounts/${encodeURIComponent(accountUid)}/balances`,
      z.looseObject({ balances: z.array(balanceSchema).default([]) }),
    );
    return result.balances;
  }

  async #json<T>(method: string, path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    const response = await this.#request(method, path, body);
    const json: unknown = await response
      .text()
      .then((text) => JSON.parse(text, (_key, value: unknown) => (typeof value === "string" ? withoutNul(value) : value)))
      .catch((cause: unknown) => {
        throw new EnableBankingApiError("Antwort ist kein JSON", response.status, path, { cause });
      });
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new EnableBankingApiError(`Unerwartete Antwort von Enable Banking: ${parsed.error.issues[0]?.message ?? ""}`, response.status, path);
    }
    return parsed.data;
  }

  async #request(method: string, path: string, body?: unknown): Promise<Response> {
    // Nur lesende Abrufe wiederholen; POST (Code gegen Sitzung tauschen) ist nicht idempotent
    const retries = method === "GET" ? MAX_RETRIES : 0;
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        const init: RequestInit = {
          method,
          headers: {
            authorization: `Bearer ${this.token()}`,
            accept: "application/json",
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          // JWT und Kontodaten gehen nur an Enable Banking selbst
          redirect: "error",
        };
        response = await fetchWithTimeout(this.#fetch, `${this.#baseUrl}${path}`, init, this.#timeoutMs);
      } catch (cause) {
        if (attempt < retries && !isTimeout(cause)) {
          await this.#sleep(backoff(attempt));
          continue;
        }
        throw new EnableBankingApiError(noAnswerText("Enable Banking", cause), 0, path, { cause });
      }
      if (response.ok) return response;
      const code = errorCode(await response.text().catch(() => ""));
      if (RETRY_STATUSES.has(response.status) && attempt < retries) {
        await this.#sleep(parseRetryAfter(response.headers.get("retry-after"), this.#now()) ?? backoff(attempt));
        continue;
      }
      throw new EnableBankingApiError(errorText(response.status, code), response.status, path, { code });
    }
  }
}

/** Fehlercode einer Fehlerantwort (ErrorResponse, https://enablebanking.com/docs/api/reference/#errorresponse); null, wenn sie keinen nennt */
function errorCode(body: string): string | null {
  try {
    const { error } = (JSON.parse(body) as { error?: unknown } | null) ?? {};
    return typeof error === "string" ? error : null;
  } catch {
    return null;
  }
}

/** Was los ist und, wenn die Person etwas tun kann, der nächste Schritt; dazwischen steht der Status */
type Satz = readonly [grund: string, schritt?: string];

const SPAETER = "Versuche es später noch einmal.";
/** Den Schritt „Neu anmelden“ nennt der Aufrufer, er kennt den Knopf und den Stand der Verbindung */
const ZUSTIMMUNG_BEENDET: Satz = ["Die Zustimmung bei der Bank gilt nicht mehr"];

/** Fehlercodes (ErrorCode, https://enablebanking.com/docs/api/reference/#errorcode), zu denen Haben mehr sagen kann als zum Status */
const CODES = new Map<string, Satz>([
  ["ASPSP_TIMEOUT", ["Die Bank antwortet gerade nicht", SPAETER]],
  ["ASPSP_ERROR", ["Die Bank meldet einen Fehler, meist eine vorübergehende Störung", SPAETER]],
  ["WRONG_TRANSACTIONS_PERIOD", ["Die Bank gibt Umsätze aus diesem Zeitraum nicht heraus", "Importiere die fehlenden Tage als Datei."]],
  // Ohne den Nutzer oft nur vier Abrufe am Tag; Enable Banking rät, sechs Stunden zu warten (https://enablebanking.com/docs/faq/)
  ["ASPSP_RATE_LIMIT_EXCEEDED", ["Die Bank erlaubt gerade keine weiteren Abrufe", "Versuche es in etwa sechs Stunden noch einmal."]],
  ["EXPIRED_SESSION", ZUSTIMMUNG_BEENDET],
  ["REVOKED_SESSION", ZUSTIMMUNG_BEENDET],
  ["CLOSED_SESSION", ZUSTIMMUNG_BEENDET],
  ["ASPSP_PSU_ACTION_REQUIRED", ["Die Bank verlangt erst etwas von dir", "Sieh im Online-Banking nach, was offen ist."]],
  ["ASPSP_ACCOUNT_NOT_ACCESSIBLE", ["Dieses Konto gibt es bei der Bank nicht, oder du hast keinen Zugriff darauf"]],
  ["REDIRECT_URI_NOT_ALLOWED", ["In der Anwendung bei Enable Banking fehlt die Redirect URL von Haben", "Trage sie dort ein."]],
  ["NO_ACCOUNTS_ADDED", ["In der Anwendung bei Enable Banking ist noch kein Konto verknüpft", "Verknüpfe es dort im Kontrollzentrum."]],
  ["UNAUTHORIZED_IP", ["Enable Banking lässt die IP-Adresse deines Servers nicht zu"]],
]);

/** 401 oder 403 ohne einen Code, der den Grund nennt: Ob es am Schlüssel oder an der Zustimmung liegt, kann nur der Aufrufer vermuten */
export function enableBankingZugangAbgelehnt(error: unknown): boolean {
  return error instanceof EnableBankingApiError && (error.status === 401 || error.status === 403) && !CODES.has(error.code ?? "");
}

function satzZumStatus(status: number): Satz {
  if (status === 401 || status === 403) return ["Enable Banking lehnt den Zugang ab"];
  if (status === 408) return ["Enable Banking antwortet gerade nicht", SPAETER];
  if (status === 429) return ["Zu viele Abrufe", SPAETER];
  return status >= 500 ? ["Enable Banking hat gerade eine Störung", SPAETER] : ["Enable Banking hat die Anfrage abgelehnt"];
}

/**
 * Den Status braucht die Doku (docs/bank-abruf.md). Die Texte der Antwort bleiben weg: Sie sind englisch und für Entwickler gedacht,
 * und ein Proxy antwortet mit HTML. Einen unbekannten Code nennt die Meldung, damit man danach suchen kann.
 */
function errorText(status: number, code: string | null): string {
  const bekannt = CODES.get(code ?? "");
  const [grund, schritt] = bekannt ?? satzZumStatus(status);
  const zusatz = !bekannt && code && /^[A-Z][A-Z_]{1,59}$/.test(code) ? `, ${code}` : "";
  return `${grund} (HTTP ${status}${zusatz}).${schritt ? ` ${schritt}` : ""}`;
}
