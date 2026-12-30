/** Nur der Fehlercode, auch aus dem Fehler, den Drizzle um den von postgres legt: Die Meldungen enthalten Verbindungsangaben */
export function datenbankCode(error: unknown): string {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === "string" ? ` (${code})` : "";
}

/** Meldet auf stderr, dass ein Befehl an der Datenbank scheiterte, und setzt Exit-Code 1 */
export function datenbankFehler(text: string, error: unknown): void {
  console.error(`${text}; ist die Datenbank erreichbar?${datenbankCode(error)}`);
  process.exitCode = 1;
}
