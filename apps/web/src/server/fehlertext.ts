import { networkErrorText, withoutUrl } from "@haben/core";

/*
 * Drizzle hängt an die Meldung einer gescheiterten Abfrage deren Werte: „Failed query: … \nparams: …“
 * (DrizzleQueryError, drizzle-orm/errors.js), also Beträge, Namen, IBANs und Verwendungszwecke. Sie stehen mit
 * Array#toString am Ende der Meldung: Ein Wert mit Zeilenumbruch (Anschrift, Rechnungstext) reicht über die Zeile
 * „params: …“ hinaus. Darum fällt alles ab „params: “ bis zum Ende weg. Die Regel gilt für das Log (log.ts) und für
 * Meldungen, die Haben speichert; das Audit-Log behält sie sonst für immer.
 */
const SQL_PARAMETER = /\n?^params: [\s\S]*/m;

/** Meldung ohne die Werte einer gescheiterten Abfrage */
export const ohneSqlParameter = (meldung: string): string => meldung.replace(SQL_PARAMETER, "");

/** So wirft Bun die Fehler von fetch, auch die beim Lesen der Antwort */
const vonFetch = (error: unknown): boolean => error instanceof TypeError && "code" in error && typeof error.code === "string";

/**
 * Meldung eines Fehlers zum Speichern und Anzeigen, ohne die Werte einer gescheiterten Abfrage und ohne die Adresse eines gescheiterten
 * Abrufs. Für einen Fehler, den ein Client unverändert von fetch weiterreicht, der deutsche Grund.
 */
export const fehlertext = (error: unknown): string =>
  vonFetch(error) ? networkErrorText(error) : withoutUrl(ohneSqlParameter(error instanceof Error ? error.message : String(error)));
