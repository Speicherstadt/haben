import { AmazonSpClient, type AmazonSpClientOptions } from "@haben/import";

/*
 * Nachgebaute SP-API für die Postgres-Tests des Amazon-Abrufs (#1947): Anmeldung, getReports (eine Seite),
 * getReportDocument und Download. Reports und Dateien setzt der Test; `drossel` lässt Downloads ab dem n-ten mit 429
 * scheitern, `drosselListe` die nächsten n Listenabfragen, `status` beantwortet jede Anfrage an die API mit diesem
 * Status, `haengt` lässt die Anfragen einer Stelle nie antworten (sie enden nur mit dem Signal). Kennungen erfunden.
 */

export interface NachgebauterReport {
  reportId: string;
  bytes: Uint8Array<ArrayBuffer>;
  createdTime: string;
  /** Beginn des Abrechnungszeitraums wie in der Liste der SP-API; fehlt er, gilt die Erzeugungszeit */
  dataStartTime?: string;
}

export function amazonApi() {
  const stand = {
    reports: [] as NachgebauterReport[],
    downloads: [] as string[],
    /** Ab diesem Download (1-basiert) antwortet getReportDocument mit 429 */
    drossel: Infinity,
    /** Status für Anmeldung und API, etwa 400 (invalid_grant) oder 403 */
    status: 200,
    /** Der S3-Download antwortet erst, wenn dieses Versprechen erfüllt ist */
    halten: null as Promise<void> | null,
    /** Retry-After-Header der 429-Antworten, null: keiner */
    retryAfter: null as string | null,
    /** Die nächsten so vielen Listenabfragen antworten mit 429 */
    drosselListe: 0,
    /** Anfragen dieser Stelle antworten nie */
    haengt: null as "liste" | "download" | null,
    /** Zahl der Anfragen, die gerade hängen */
    haengende: 0,
    /** Zeitgrenze je Anfrage im Client, undefined: Standard */
    anfrageZeitMs: undefined as number | undefined,
  };
  const haengen = (init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      const signal = init?.signal;
      stand.haengende++;
      const ende = () => {
        stand.haengende--;
        reject(signal!.reason);
      };
      if (signal?.aborted) return ende();
      signal?.addEventListener("abort", ende, { once: true });
    });
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/o2/token") {
      if (stand.status === 400)
        return Response.json({ error: "invalid_grant", error_description: "The request has an invalid grant parameter" }, { status: 400 });
      return Response.json({ access_token: "Atza|zugang", expires_in: 3600 });
    }
    if (stand.status === 403) return Response.json({ errors: [{ code: "Unauthorized", message: "Access to requested resource is denied." }] }, { status: 403 });
    if (url.pathname === "/reports/2021-06-30/reports") {
      if (stand.haengt === "liste") return haengen(init);
      if (stand.drosselListe > 0) {
        stand.drosselListe--;
        return Response.json(
          { errors: [{ code: "QuotaExceeded" }] },
          { status: 429, headers: stand.retryAfter === null ? {} : { "retry-after": stand.retryAfter } },
        );
      }
      return Response.json({
        reports: stand.reports.map((r) => ({
          reportId: r.reportId,
          reportDocumentId: `DOC-${r.reportId}`,
          createdTime: r.createdTime,
          ...(r.dataStartTime ? { dataStartTime: r.dataStartTime } : {}),
          processingStatus: "DONE",
        })),
      });
    }
    const doc = /^\/reports\/2021-06-30\/documents\/DOC-(.+)$/.exec(url.pathname);
    if (doc) {
      if (stand.downloads.length + 1 >= stand.drossel)
        return Response.json(
          { errors: [{ code: "QuotaExceeded" }] },
          { status: 429, headers: stand.retryAfter === null ? {} : { "retry-after": stand.retryAfter } },
        );
      return Response.json({ url: `https://tortuga-prod-eu.s3-eu-west-1.amazonaws.com/${doc[1]}` });
    }
    if (url.origin === "https://tortuga-prod-eu.s3-eu-west-1.amazonaws.com") {
      if (stand.haengt === "download") return haengen(init);
      if (stand.halten) await stand.halten;
      const report = stand.reports.find((r) => r.reportId === url.pathname.slice(1));
      if (!report) return new Response("", { status: 404 });
      stand.downloads.push(report.reportId);
      return new Response(report.bytes);
    }
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const factory = (options: AmazonSpClientOptions) =>
    new AmazonSpClient({
      ...options,
      baseUrl: "https://sp.example",
      tokenUrl: "https://sp.example/auth/o2/token",
      fetch: fetchFn,
      sleep: async () => {},
      anfrageZeitMs: stand.anfrageZeitMs,
    });
  return { stand, factory };
}
