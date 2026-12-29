import { networkErrorText } from "@haben/core";

/*
 * Zeitgrenze für die API-Clients. Ohne eigenes Signal gibt `fetch` in Bun erst nach fünf Minuten Stille auf; mit drei Wiederholungen
 * hinge ein Abruf rund 20 Minuten.
 */

/** Je Anfrage samt Antwort. Braucht ein Anbieter länger, nennt sein Client eine eigene Grenze und den Grund */
export const REQUEST_TIMEOUT_MS = 30_000;

/** Die Zeitgrenze ist abgelaufen. Der Client wiederholt die Anfrage dann nicht, sonst dauerte es ein Vielfaches */
export const isTimeout = (error: unknown): boolean => error instanceof Error && error.name === "TimeoutError";

/** Meldung, wenn von `provider` keine oder keine ganze Antwort kam */
export const noAnswerText = (provider: string, error: unknown): string =>
  isTimeout(error) ? `${provider} antwortet nicht. Versuche es später noch einmal.` : `${provider} nicht erreichbar: ${networkErrorText(error)}`;

/**
 * `fetch` mit Zeitgrenze, liest eine gelungene Antwort gleich ganz: Verstummt sie oder reißt sie ab, scheitert schon diese Anfrage,
 * nicht erst der Aufrufer beim Lesen. Bei einem Fehlerstatus zählt der Status, auch wenn sein Text ausbleibt; den liest der Aufrufer.
 * `read` liest die gelungene Antwort, etwa mit einer Grenze für die Größe.
 */
export async function fetchWithTimeout(
  doFetch: typeof fetch,
  url: string | URL,
  init: RequestInit,
  timeoutMs: number,
  read: (response: Response) => Promise<ArrayBuffer | Uint8Array<ArrayBuffer>> = (response) => response.arrayBuffer(),
): Promise<Response> {
  const response = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) return response;
  const body = await read(response);
  // Eine Antwort mit 204 darf keinen Inhalt haben, auch keinen leeren
  return new Response(body.byteLength > 0 ? body : null, response);
}
