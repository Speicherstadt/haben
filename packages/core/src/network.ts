const REASONS: Record<string, string> = {
  EAI_AGAIN: "Name nicht auflösbar, DNS antwortet nicht",
  ENOTFOUND: "Name nicht auflösbar",
  ECONNREFUSED: "Verbindung abgelehnt, Firewall oder Proxy prüfen",
  ETIMEDOUT: "Zeitüberschreitung, Firewall oder Proxy prüfen",
  UND_ERR_CONNECT_TIMEOUT: "Zeitüberschreitung, Firewall oder Proxy prüfen",
  ECONNRESET: "Verbindung abgebrochen, Firewall oder Proxy prüfen",
  ENETUNREACH: "Netz nicht erreichbar",
  EHOSTUNREACH: "Host nicht erreichbar",
  UnexpectedRedirect: "Unerwartete Weiterleitung, Proxy prüfen",
  ZlibError: "Antwort beschädigt, Proxy prüfen",
  BrotliDecompressionError: "Antwort beschädigt, Proxy prüfen",
  ZstdDecompressionError: "Antwort beschädigt, Proxy prüfen",
};

const CERTIFICATE = /CERT|SIGNATURE|SELF_SIGNED|ALTNAME/;

/** Fehlercode aus der Ursachenkette; Node legt ihn bei fetch eine Ebene unter „fetch failed“ ab */
function errorCode(error: unknown, depth = 0): string | null {
  if (!error || typeof error !== "object" || depth > 4) return null;
  const { code, cause, errors } = error as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof code === "string") return code;
  // Bei IPv4 und IPv6 parallel kommt ein AggregateError
  if (Array.isArray(errors)) {
    for (const inner of errors) {
      const found = errorCode(inner, depth + 1);
      if (found) return found;
    }
  }
  return errorCode(cause, depth + 1);
}

const BUN_URL = / fetching "\S*"\. For more information, pass `verbose: true` in the second argument to fetch\(\)/;

/**
 * Meldung ohne die abgerufene Adresse. Bun hängt sie an manche Fehler von fetch, etwa bei einer Weiterleitung oder einer beschädigten
 * Antwort: „UnexpectedRedirect fetching "https://…". For more information, …“ (Bun 1.5.0, src/runtime/webcore/fetch/FetchTasklet.rs).
 * In eine Meldung, die gespeichert und angezeigt wird, gehört nur der Grund. Nur dieser Zusatz: Auch der Text eines Anbieters kann
 * „fetching "…"“ enthalten.
 */
export const withoutUrl = (message: string): string => message.replace(BUN_URL, "");

/** Lesbarer Grund für einen gescheiterten fetch-Aufruf, z. B. „Name nicht auflösbar, DNS antwortet nicht (EAI_AGAIN)“ */
export function networkErrorText(error: unknown): string {
  const code = errorCode(error);
  const message = withoutUrl(error instanceof Error ? error.message : String(error));
  if (!code) return message;
  const reason = REASONS[code] ?? (CERTIFICATE.test(code) ? "Zertifikat nicht vertrauenswürdig, TLS-Proxy oder CA prüfen" : message);
  return reason === code ? code : `${reason} (${code})`;
}
