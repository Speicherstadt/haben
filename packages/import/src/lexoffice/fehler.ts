/* Fehlerklassen und Fehlertexte des Lexware-Office-Clients (client.ts): API-Fehler, Schemafehler und die Texte dazu. */
import type { z } from "zod";

/** Fehler beim Zugriff auf die Lexware-Office-API (HTTP-Fehler, Netzwerk, unerwartete Antwort). */
export class LexofficeApiError extends Error {
  /** HTTP-Status; 0 bei Netzwerkfehlern. Bei Schemafehlern der (erfolgreiche) Status der Antwort. */
  readonly status: number;
  /** Angefragter Pfad relativ zur Basis-URL, z. B. "/vouchers/…" */
  readonly path: string;
  constructor(message: string, status: number, path: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "LexofficeApiError";
    this.status = status;
    this.path = path;
  }
}

/** Die Antwort passt nicht zum erwarteten Schema. */
export class LexofficeSchemaError extends LexofficeApiError {
  readonly issues: readonly z.core.$ZodIssue[];
  constructor(message: string, status: number, path: string, issues: readonly z.core.$ZodIssue[]) {
    super(message, status, path);
    this.name = "LexofficeSchemaError";
    this.issues = issues;
  }
}

export function isStatus(e: unknown, ...statuses: number[]): boolean {
  return e instanceof LexofficeApiError && !(e instanceof LexofficeSchemaError) && statuses.includes(e.status);
}

/** null, wenn die API mit einem dieser Status antwortet: Dann gibt es das Gefragte nicht */
export async function nullOn<T>(request: Promise<T>, ...statuses: number[]): Promise<T | null> {
  try {
    return await request;
  } catch (e) {
    if (isStatus(e, ...statuses)) return null;
    throw e;
  }
}

export function errorMessage(status: number, path: string, body: string): string {
  if (status === 401) return "API-Schlüssel ungültig oder abgelaufen";
  if (status === 403) {
    return "Kein Zugriff – die Public API ist nur im Tarif XL enthalten oder der Schlüssel hat keine Berechtigung";
  }
  if (status === 429) return `Rate-Limit der Lexware-API überschritten (GET ${path}), auch nach mehreren Versuchen`;
  const detail = apiErrorDetail(body);
  const prefix = status === 404 ? `Nicht gefunden: GET ${path}` : `Lexware-API-Fehler ${status} bei GET ${path}`;
  return detail ? `${prefix} – ${detail}` : prefix;
}

/** Fehlertext aus den beiden Fehlerformaten der API (message bzw. IssueList) ziehen. */
function apiErrorDetail(body: string): string {
  if (!body) return "";
  let text = body;
  try {
    const j = JSON.parse(body) as { message?: unknown; IssueList?: { i18nKey?: string; source?: string }[] };
    if (typeof j.message === "string") text = j.message;
    else if (Array.isArray(j.IssueList)) text = j.IssueList.map((i) => [i.source, i.i18nKey].filter(Boolean).join(": ")).join("; ");
  } catch {
    // kein JSON – Rohtext verwenden
  }
  text = text.replace(/\s+/g, " ").trim();
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

export function describeIssue(issue: z.core.$ZodIssue): string {
  const where = issue.path.length ? issue.path.map(String).join(".") : "(Wurzel)";
  switch (issue.code) {
    case "invalid_type":
      return `Feld „${where}“: erwartet ${typeName(issue.expected)}`;
    case "invalid_union":
      return `Feld „${where}“: Wert hat keinen der erwarteten Typen`;
    default:
      return `Feld „${where}“: ${issue.message}`;
  }
}

function typeName(t: string): string {
  const names: Record<string, string> = {
    string: "Text",
    number: "Zahl",
    boolean: "Wahrheitswert",
    object: "Objekt",
    array: "Liste",
  };
  return names[t] ?? t;
}
