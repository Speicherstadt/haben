/*
 * Drizzle hängt an die Meldung einer gescheiterten Abfrage deren Werte: „Failed query: … \nparams: …“
 * (DrizzleQueryError, drizzle-orm/errors.js), also Beträge, Namen, IBANs und Verwendungszwecke. Sie stehen mit
 * Array#toString am Ende der Meldung: Ein Wert mit Zeilenumbruch (Anschrift, Rechnungstext) reicht über die Zeile
 * „params: …“ hinaus. Darum fällt alles ab „params: “ bis zum Ende weg. Die Regel gilt für das Log (log.ts) und für jede
 * Meldung, die Haben speichert oder anzeigt; das Audit-Log behält sie sonst für immer.
 */
const SQL_PARAMETER = /\n?^params: [\s\S]*/m;

/** Meldung ohne die Werte einer gescheiterten Abfrage */
export const ohneSqlParameter = (meldung: string): string => meldung.replace(SQL_PARAMETER, "");

/** Meldung eines Fehlers zum Speichern und Anzeigen, ohne die Werte einer gescheiterten Abfrage */
export const fehlertext = (error: unknown): string => ohneSqlParameter(error instanceof Error ? error.message : String(error));
