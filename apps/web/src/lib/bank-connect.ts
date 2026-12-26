import { kalenderjahrZeitraum, kalenderjahr } from "@haben/core";

/** Vorgabe für „Umsätze abrufen ab“ beim Verbinden einer Bank: der Jahresbeginn */
export function defaultFetchFrom(today: string): string {
  // Kalenderjahr: Abruf der Bank ab Jahresbeginn, technische Vorgabe
  return kalenderjahrZeitraum(kalenderjahr(today)).von;
}

/**
 * Der Tag, mit dem „Zugang ändern“ das Formular öffnet (#4211). Abgesendet gilt er für Konten, die Haben noch nicht
 * abgerufen hat: Hat die Verbindung solche, ist es ihr Tag, sonst der ihrer übrigen Konten. Von mehreren der späteste, denn
 * Umsätze davor lassen sich als Datei nachholen, zu früh abgerufene aber nicht löschen. Ohne gespeicherten Tag die Vorgabe.
 */
export function storedFetchFrom(accounts: readonly { syncedTo: string | null; fetchFrom?: string }[], today: string): string {
  const neverSynced = accounts.filter((a) => !a.syncedTo);
  const days = (neverSynced.length > 0 ? neverSynced : accounts).flatMap((a) => a.fetchFrom ?? []);
  return days.sort().at(-1) ?? defaultFetchFrom(today);
}

/**
 * Der Tag, den das Formular beim Verbinden mitschickt. Die Vorgabe geht nicht mit: Ohne gewählten Tag schließt der
 * erste Abruf nahtlos an Umsätze aus einer Datei an, auch wenn die im Vorjahr enden; mit dem Jahresbeginn fehlten
 * die Wochen dazwischen still. Nur ein selbst geänderter Tag (Umzug unter dem Jahr) gilt.
 */
export function fetchFromForConnect(value: string, today: string): string | null {
  return !value || value === defaultFetchFrom(today) ? null : value;
}
