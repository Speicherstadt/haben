import type { z } from "zod";
import { parseContentDispositionFilename } from "../dateiname.ts";
import { narrowByCreation, SearchWindowError, VOUCHERLIST_LIMIT } from "./belegliste.ts";
import { abortableSleep, backoff, isAbortError, parseRetryAfter, RETRY_STATUSES } from "../retry.ts";
import { describeIssue, errorMessage, isStatus, LexofficeApiError, LexofficeSchemaError } from "./fehler.ts";
import {
  lexArticleSchema,
  lexContactSchema,
  lexDocumentFileSchema,
  lexPaymentsSchema,
  lexPostingCategoriesSchema,
  lexProfileSchema,
  lexRecurringListItemSchema,
  lexRecurringTemplateSchema,
  lexSalesDocumentSchema,
  lexVoucherListItemSchema,
  lexVoucherSchema,
  pageSchema,
  type LexArticle,
  type LexContact,
  type LexFile,
  type LexOrderDocumentType,
  type LexPayments,
  type LexPostingCategory,
  type LexProfile,
  type LexRecurringListItem,
  type LexRecurringTemplate,
  type LexSalesDocument,
  type LexSalesDocumentType,
  type LexVoucher,
  type LexVoucherListItem,
  type LexVoucherListType,
} from "./types.ts";

export const LEXOFFICE_DEFAULT_BASE_URL = "https://api.lexware.io/v1";

/** Maximale Seitengröße von /voucherlist laut Doku. */
const VOUCHERLIST_PAGE_SIZE = 250;
/** /contacts: Maximum nicht sicher belegt (vermutlich 250) – 100 ist auf jeden Fall erlaubt. */
const CONTACTS_PAGE_SIZE = 100;
const ARTICLES_PAGE_SIZE = 100;
/** /recurring-templates: Maximum laut Doku */
const RECURRING_PAGE_SIZE = 250;
/** Schutz gegen eine Endlosschleife, falls die API nie `last: true` meldet. */
const MAX_PAGES = 10_000;

export interface LexofficeClientOptions {
  apiKey: string;
  /** Standard "https://api.lexware.io/v1"; "https://api.lexoffice.io/v1" funktioniert ebenfalls. */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Mindestabstand zwischen zwei Request-Starts (Standard 600 ms ≈ 1,7 Requests/s). */
  minIntervalMs?: number;
  /** Wiederholungen bei 429/502/503/504 und Netzwerkfehlern (Standard 5). */
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Uhr für die Drosselung (Standard Date.now) – für Tests injizierbar. */
  now?: () => number;
  signal?: AbortSignal;
}

const SALES_PATHS: Record<LexSalesDocumentType, string> = {
  invoice: "invoices",
  creditnote: "credit-notes",
  downpaymentinvoice: "down-payment-invoices",
};

const ORDER_PATHS: Record<LexOrderDocumentType, string> = {
  quotation: "quotations",
  orderconfirmation: "order-confirmations",
  deliverynote: "delivery-notes",
};

interface RawResponse {
  ok: boolean;
  status: number;
  headers: Headers;
  bytes: Uint8Array;
}

/**
 * Lesender Client für die Lexware Office Public API. Alle Requests laufen
 * nacheinander durch eine Drossel (Rate-Limit ca. 2 Requests/s je Schlüssel).
 *
 * Die zurückgegebenen Objekte sind das vollständige JSON der API (Zod parst
 * "loose" und ohne Transforms) und können so archiviert werden.
 */
export class LexofficeClient {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #minIntervalMs: number;
  readonly #maxRetries: number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #now: () => number;
  readonly #signal: AbortSignal | undefined;
  #gate: Promise<void> = Promise.resolve();
  #lastStart: number | null = null;

  constructor(options: LexofficeClientOptions) {
    if (!options.apiKey.trim()) throw new Error("API-Schlüssel fehlt");
    this.#apiKey = options.apiKey.trim();
    this.#baseUrl = (options.baseUrl ?? LEXOFFICE_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.#minIntervalMs = options.minIntervalMs ?? 600;
    this.#maxRetries = options.maxRetries ?? 5;
    this.#signal = options.signal;
    this.#sleep = options.sleep ?? ((ms) => abortableSleep(ms, this.#signal));
    this.#now = options.now ?? Date.now;
  }

  // ------------------------------------------------------------ Endpunkte

  async profile(): Promise<LexProfile> {
    return this.#json("/profile", lexProfileSchema);
  }

  async postingCategories(): Promise<LexPostingCategory[]> {
    return this.#json("/posting-categories", lexPostingCategoriesSchema);
  }

  /** Alle Kontakte (alle Seiten, nach id dedupliziert). */
  async *contacts(): AsyncGenerator<LexContact> {
    const seen = new Set<string>();
    for await (const c of this.#pages("/contacts", {}, lexContactSchema, CONTACTS_PAGE_SIZE)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      yield c;
    }
  }

  /** Artikel aller Seiten, nach id dedupliziert. */
  async *articles(): AsyncGenerator<LexArticle> {
    const seen = new Set<string>();
    for await (const a of this.#pages("/articles", {}, lexArticleSchema, ARTICLES_PAGE_SIZE)) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      yield a;
    }
  }

  /**
   * Alle Einträge der Belegliste für die angegebenen Typen, in jedem Status,
   * archiviert und nicht archiviert. Ob ein Weglassen von `archived` beides
   * liefert, ist nicht sicher dokumentiert – daher zwei Durchläufe
   * (archived=false, dann archived=true) und Deduplizierung nach id. Über der Grenze
   * von 10.000 Einträgen je Durchlauf nach Anlagedatum eingegrenzt (belegliste.ts).
   */
  async *voucherList(types: LexVoucherListType[]): AsyncGenerator<LexVoucherListItem> {
    if (types.length === 0) return;
    const seen = new Set<string>();
    for (const archived of [false, true]) {
      const query = {
        voucherType: [...new Set(types)].join(","),
        voucherStatus: "any",
        archived: String(archived),
        // Aufsteigend nach Anlage: während des Imports neu angelegte Belege landen
        // am Ende statt alle Seiten zu verschieben.
        sort: "createdDate,ASC",
      };
      const pages = (range: Record<string, string>) =>
        this.#pages("/voucherlist", { ...query, ...range }, lexVoucherListItemSchema, VOUCHERLIST_PAGE_SIZE, VOUCHERLIST_LIMIT);
      for await (const item of narrowByCreation(pages, this.#now())) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        yield item;
      }
    }
  }

  async salesDocument(type: LexSalesDocumentType, id: string): Promise<LexSalesDocument> {
    return this.#json(`/${SALES_PATHS[type]}/${enc(id)}`, lexSalesDocumentSchema);
  }

  /**
   * Original-PDF eines Rechnungsmodul-Belegs. Erst `GET …/{id}/file`; bei 404/406
   * Rückfall auf das ältere `GET …/{id}/document` → documentFileId → `GET /files/{id}`.
   * null, wenn es kein PDF gibt (z. B. Entwurf).
   */
  async salesDocumentPdf(type: LexSalesDocumentType, id: string): Promise<LexFile | null> {
    return this.#pdf(`/${SALES_PATHS[type]}/${enc(id)}`);
  }

  /**
   * Angebot, Auftragsbestätigung oder Lieferschein. Die Antwort hat die Form der Rechnungen; ein Lieferschein
   * trägt keine Summen (developers.lexware.io, Delivery Notes Endpoint).
   */
  async orderDocument(type: LexOrderDocumentType, id: string): Promise<LexSalesDocument> {
    return this.#json(`/${ORDER_PATHS[type]}/${enc(id)}`, lexSalesDocumentSchema);
  }

  /** Original-PDF eines Auftragsdokuments, auf demselben Weg wie bei Rechnungen; null, wenn es keins gibt. */
  async orderDocumentPdf(type: LexOrderDocumentType, id: string): Promise<LexFile | null> {
    return this.#pdf(`/${ORDER_PATHS[type]}/${enc(id)}`);
  }

  /** Serienvorlagen aller Seiten, nach id dedupliziert; Positionen nennt erst recurringTemplate. */
  async *recurringTemplates(): AsyncGenerator<LexRecurringListItem> {
    const seen = new Set<string>();
    for await (const t of this.#pages("/recurring-templates", { sort: "createdDate,ASC" }, lexRecurringListItemSchema, RECURRING_PAGE_SIZE)) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      yield t;
    }
  }

  /** Eine Serienvorlage mit Positionen. Das Beispiel der Doku kürzt hier die Termine; fehlen sie, gelten die aus der Liste. */
  async recurringTemplate(listed: LexRecurringListItem): Promise<LexRecurringTemplate> {
    const template = await this.#json(`/recurring-templates/${enc(listed.id)}`, lexRecurringTemplateSchema);
    return { ...template, recurringTemplateSettings: { ...listed.recurringTemplateSettings, ...template.recurringTemplateSettings } };
  }

  async #pdf(base: string): Promise<LexFile | null> {
    try {
      return await this.#binary(`${base}/file`, "application/pdf");
    } catch (e) {
      if (!isStatus(e, 404, 406)) throw e;
    }
    let documentFileId: string;
    try {
      documentFileId = (await this.#json(`${base}/document`, lexDocumentFileSchema)).documentFileId;
    } catch (e) {
      if (isStatus(e, 404, 406)) return null;
      throw e;
    }
    return this.#binary(`/files/${enc(documentFileId)}`, "application/pdf");
  }

  /** E-Rechnungs-XML (XRechnung/ZUGFeRD), falls vorhanden; sonst null. */
  async salesDocumentXml(type: LexSalesDocumentType, id: string): Promise<LexFile | null> {
    try {
      const f = await this.#binary(`/${SALES_PATHS[type]}/${enc(id)}/file`, "application/xml");
      // Falls die API das Accept ignoriert und doch ein PDF schickt: kein XML.
      return f.mimeType.includes("xml") ? f : null;
    } catch (e) {
      if (isStatus(e, 404, 406)) return null;
      throw e;
    }
  }

  async voucher(id: string): Promise<LexVoucher> {
    return this.#json(`/vouchers/${enc(id)}`, lexVoucherSchema);
  }

  /**
   * Original eines Beleg-Anhangs. Ohne Vorgabe im Accept kommt bei einer XRechnung das XML, mit application/pdf nur ihre
   * PDF-Ansicht (developers.lexware.io, Files Endpoint, Download a file, Tabelle „bookkeeping vouchers“).
   */
  async file(id: string): Promise<LexFile> {
    return this.#binary(`/files/${enc(id)}`, "*/*");
  }

  /** PDF-Ansicht zu einem Anhang, dessen Original ein XML ist; null, wenn es keine gibt */
  async filePreview(id: string): Promise<LexFile | null> {
    try {
      return await this.#binary(`/files/${enc(id)}`, "application/pdf");
    } catch (e) {
      if (isStatus(e, 404) || isStatus(e, 406)) return null;
      throw e;
    }
  }

  /** XML zu einem Anhang; null, wenn sein Original keins ist (404, dieselbe Tabelle), auch bei ZUGFeRD */
  async fileXml(id: string): Promise<LexFile | null> {
    try {
      const f = await this.#binary(`/files/${enc(id)}`, "application/xml");
      // Wie bei salesDocumentXml: Ignoriert die API das Accept und schickt doch ein PDF, ist es kein XML
      return f.mimeType.includes("xml") ? f : null;
    } catch (e) {
      if (isStatus(e, 404)) return null;
      throw e;
    }
  }

  /** Zahlungsinformationen zu einem Beleg; null, wenn die API dafür keine liefert (404). */
  async payments(voucherId: string): Promise<LexPayments | null> {
    try {
      return await this.#json(`/payments/${enc(voucherId)}`, lexPaymentsSchema);
    } catch (e) {
      if (isStatus(e, 404)) return null;
      throw e;
    }
  }

  // ------------------------------------------------------------ Interna

  /** Alle Seiten; mit `limit` ein SearchWindowError, sobald die Abfrage so viele Einträge trifft */
  async *#pages<S extends z.ZodType>(
    path: string,
    query: Record<string, string>,
    item: S,
    size: number,
    limit = Number.POSITIVE_INFINITY,
  ): AsyncGenerator<z.infer<S>> {
    const schema = pageSchema(item);
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({ ...query, page: String(page), size: String(size) });
      const data = (await this.#json(`${path}?${params.toString()}`, schema)) as {
        content: z.infer<S>[];
        last?: boolean | null;
        totalPages?: number | null;
        totalElements?: number | null;
      };
      if ((data.totalElements ?? 0) >= limit) throw new SearchWindowError(`Zu viele Einträge bei ${path}`);
      yield* data.content;
      if (data.content.length === 0) return;
      if (data.last === true) return;
      if (typeof data.totalPages === "number" && page + 1 >= data.totalPages) return;
      if (data.last == null && data.totalPages == null && data.content.length < size) return;
    }
    throw new LexofficeApiError(`Zu viele Seiten bei ${path} – Abbruch`, 0, path);
  }

  async #json<S extends z.ZodType>(path: string, schema: S): Promise<z.infer<S>> {
    const res = await this.#request(path, "application/json");
    let data: unknown;
    try {
      data = JSON.parse(new TextDecoder().decode(res.bytes));
    } catch (cause) {
      throw new LexofficeApiError(`Antwort von GET ${path} ist kein gültiges JSON`, res.status, path, { cause });
    }
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      const issues = parsed.error.issues;
      const shown = issues.slice(0, 3).map(describeIssue).join("; ");
      const more = issues.length > 3 ? ` (und ${issues.length - 3} weitere)` : "";
      throw new LexofficeSchemaError(`Unerwartete Antwort von GET ${path}: ${shown}${more}`, res.status, path, issues);
    }
    return parsed.data;
  }

  async #binary(path: string, accept: string): Promise<LexFile> {
    const res = await this.#request(path, accept);
    const contentType = res.headers.get("content-type") ?? "";
    const mimeType = contentType.split(";")[0]!.trim().toLowerCase() || "application/octet-stream";
    const disposition = res.headers.get("content-disposition");
    return { bytes: res.bytes, mimeType, filename: disposition ? parseContentDispositionFilename(disposition) : null };
  }

  /** Ein Versuch samt Inhalt: Auch mitten in der Antwort kann die Verbindung abbrechen (#4520) */
  async #fetchAll(path: string, accept: string): Promise<RawResponse> {
    const res = await this.#fetch(this.#baseUrl + path, {
      method: "GET",
      headers: { Authorization: `Bearer ${this.#apiKey}`, Accept: accept },
      signal: this.#signal,
    });
    const body = await res.arrayBuffer().catch((cause: unknown) => {
      if (this.#signal?.aborted || isAbortError(cause)) throw cause;
      if (!res.ok) return new ArrayBuffer(0);
      // Mit dem Status der Antwort: 0 hieße für den Aufrufer, dass die Verbindung fehlt oder der Lauf abgebrochen ist
      throw new LexofficeApiError(`Verbindung bei GET ${path} mitten in der Antwort abgebrochen: ${errorText(cause)}`, res.status, path, { cause });
    });
    return { ok: res.ok, status: res.status, headers: res.headers, bytes: new Uint8Array(body) };
  }

  async #request(path: string, accept: string): Promise<RawResponse> {
    for (let attempt = 0; ; attempt++) {
      this.#checkAborted(path);
      await this.#throttle();
      this.#checkAborted(path);
      let res: RawResponse;
      try {
        res = await this.#fetchAll(path, accept);
      } catch (cause) {
        if (this.#signal?.aborted || isAbortError(cause)) {
          throw new LexofficeApiError("Import abgebrochen", 0, path, { cause });
        }
        if (attempt < this.#maxRetries) {
          await this.#sleep(backoff(attempt));
          continue;
        }
        if (cause instanceof LexofficeApiError) throw cause;
        throw new LexofficeApiError(`Netzwerkfehler bei GET ${path}: ${errorText(cause)}`, 0, path, { cause });
      }

      if (res.ok) return res;

      const body = new TextDecoder().decode(res.bytes);
      if (RETRY_STATUSES.has(res.status) && attempt < this.#maxRetries) {
        const retryAfter = parseRetryAfter(res.headers.get("retry-after"), this.#now());
        await this.#sleep(retryAfter ?? backoff(attempt));
        continue;
      }
      throw new LexofficeApiError(errorMessage(res.status, path, body), res.status, path);
    }
  }

  /** Serialisiert die Request-Starts mit mindestens minIntervalMs Abstand. */
  #throttle(): Promise<void> {
    const next = this.#gate.then(async () => {
      if (this.#lastStart !== null) {
        const wait = this.#lastStart + this.#minIntervalMs - this.#now();
        if (wait > 0) await this.#sleep(wait);
      }
      this.#lastStart = this.#now();
    });
    // Ein Fehler (z. B. Abbruch im sleep) darf die Kette nicht dauerhaft blockieren.
    this.#gate = next.catch(() => undefined);
    return next;
  }

  #checkAborted(path: string): void {
    if (this.#signal?.aborted) throw new LexofficeApiError("Import abgebrochen", 0, path, { cause: this.#signal.reason });
  }
}

// ------------------------------------------------------------ Hilfsfunktionen

function enc(id: string): string {
  return encodeURIComponent(id);
}

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
