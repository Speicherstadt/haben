import { isTransientAnthropicError, SCHEMA_VERFEHLT } from "./extraction-anthropic.ts";
import { ExtractionError } from "./extraction-schema.ts";

/*
 * Erneut auslesen nach einem vorübergehenden Fehler (#3627): Haben fragt nie sofort erneut, denn das verlängerte eine
 * Überlastung nur (#1735). Erst nach der eingestellten Wartezeit reiht es den Beleg wieder in die Warteschlange, mit
 * denselben Grenzen wie jede andere Auslesung, und höchstens so oft wie eingestellt.
 */

/** Wartezeit in Minuten und Höchstzahl der Versuche, den ersten mitgezählt (Firmendaten) */
export interface RetrySettings {
  minutes: number;
  attempts: number;
}

/** Gründe, nach denen ein zweiter Versuch helfen kann; Fehler des Anthropic-SDK prüft `isTransientAnthropicError` */
const TRANSIENT_REASONS = new Set(["http-429", "zeitueberschreitung", "nicht-erreichbar", "pdf-ausgelastet", SCHEMA_VERFEHLT]);

/**
 * Vorübergehend: ausgelastet, Zeitüberschreitung, nicht erreichbar, PDF-Leser ausgelastet, Schema verfehlt, Fehler des
 * Dienstes (5xx). Ein abgelehnter Schlüssel, ein unbekanntes Modell, ein unlesbares PDF oder eine Grenze je Anfrage bleiben, wie sie sind.
 */
export function isTransient(error: unknown): boolean {
  if (error instanceof ExtractionError) return TRANSIENT_REASONS.has(error.reason) || /^http-5\d\d$/.test(error.reason);
  return isTransientAnthropicError(error);
}

/** Nach einem Fehlschlag: welcher Versuch das war und wann der nächste kommt (null = keiner mehr) */
export function afterFailure(previous: number | null, retry: RetrySettings | null, transient: boolean, now: Date): { attempt: number; retryAt: Date | null } {
  const attempt = (previous ?? 0) + 1;
  const again = transient && retry !== null && attempt < retry.attempts;
  return { attempt, retryAt: again ? new Date(now.getTime() + retry.minutes * 60_000) : null };
}

/** Der nächste Versuch für die Anzeige am Beleg, solange einer aussteht und die Einstellung gilt */
export function nextAttempt(
  doc: { extractionStatus: string; extractionAttempt: number | null; extractionRetryAt: Date | null },
  retry: RetrySettings | null,
): { attempt: number; of: number; at: Date } | null {
  if (doc.extractionStatus !== "fehler" || !doc.extractionRetryAt || !retry) return null;
  const attempt = (doc.extractionAttempt ?? 0) + 1;
  // Wurde die Höchstzahl gesenkt, kommt kein Versuch mehr
  return attempt > retry.attempts ? null : { attempt, of: retry.attempts, at: doc.extractionRetryAt };
}
