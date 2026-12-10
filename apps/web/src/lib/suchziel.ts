/* Suchfeld einer Liste, dessen Suche nach einer Pause in die Adresse kommt (Bank, Belegliste, Filter über Listen in ListenFilter.tsx) */

export type Textfilter = "suche" | "konto" | "projekt" | "taetigkeit";
type Ort = { pathname: string; search: Partial<Record<Textfilter, unknown>> };

/**
 * Suche der Adresse, zu der der Router gerade geht, auch solange sie noch lädt; beim Verlassen der Seite die bisherige.
 * `location` ist noch nicht geprüft: Eine von Hand geschriebene Zahl (`?suche=2026`) liest der Router als Zahl.
 */
export function suchziel({ location, resolvedLocation }: { location: Ort; resolvedLocation?: Ort }, initial: string, feld: Textfilter = "suche"): string {
  if (location.pathname !== resolvedLocation?.pathname) return initial;
  const suche = location.search[feld];
  return typeof suche === "string" || typeof suche === "number" ? String(suche) : "";
}

/** Getippte, noch nicht übernommene Suche; `null`, sobald sie in der Adresse steht. Danach gilt die Adresse, auch wenn „Nächsten offenen“ sie leert */
export function offenerEntwurf(entwurf: string | null, suche: string): string | null {
  return entwurf === suche ? null : entwurf;
}
