import { SevdeskApiError } from "./error.ts";

/** Eine Seite einer Liste und die Gesamtzahl, wenn sevDesk sie nennt (`countAll=true`) */
export interface ListPage<T> {
  objects: T[];
  total: number | null;
}

/** `total` der Listenantwort als Zahl; fehlt sie oder ist sie keine Zahl, null */
export function totalOf(total: string | number | null | undefined): number | null {
  if (total == null || total === "") return null;
  const n = Number(total);
  return Number.isFinite(n) ? n : null;
}

/** Höchstens so viele Einträge je Anfrage (sevDesk-API, Pagination) */
const MAX_LIMIT = 1000;
/** Seitengrößen der weiteren Durchläufe: andere Grenzen, damit ein verschobener Eintrag auf eine Seite fällt */
const NACHLAUF = [1000, 999, 997, 991];

/**
 * Alle Einträge einer Liste, seitenweise. sevDesk sortiert etwa Belege nach Datum und reicht bei gleichem Datum an der
 * Seitengrenze je Abfrage eine andere Reihenfolge aus: Ein Eintrag kommt doppelt, ein anderer gar nicht (Version 1.0
 * belegt, eine Sortierung nach id nimmt die API nicht an). Jede Seite fragt deshalb mit `countAll` die Gesamtzahl
 * ab. Fehlen danach eindeutige Einträge, blättert Haben die Liste noch einmal mit anderen Seitengrößen (höchstens 1000
 * je Anfrage), bis alle da sind; sonst bricht der Abruf ab. Ohne Gesamtzahl gilt ein doppelter Eintrag als Zeichen für
 * einen fehlenden, der Abruf bricht dann ebenso ab. `seite` hängt die Abfrage an die eigene der Liste an.
 */
export async function* blaettern<T>(
  path: string,
  seite: (query: Record<string, string>) => Promise<ListPage<T>>,
  { pageSize, maxPages }: { pageSize: number; maxPages: number },
): AsyncGenerator<T> {
  const seen = new Set<string>();
  let doppelt = false;
  let total: number | null = null;
  const durchlauf = async function* (size: number): AsyncGenerator<T> {
    for (let page = 0; ; page++) {
      if (page === maxPages) throw new SevdeskApiError(`Zu viele Seiten bei ${path} – Abbruch`, 0, path);
      const list = await seite({ countAll: "true", limit: String(size), offset: String(page * size) });
      // Die höchste Gesamtzahl gilt: Kommt während des Abrufs ein Eintrag dazu, verdeckt er sonst einen fehlenden
      if (list.total !== null) total = Math.max(total ?? 0, list.total);
      for (const o of list.objects) {
        const key = String((o as { id: string | number }).id);
        if (seen.has(key)) doppelt = true;
        else {
          seen.add(key);
          yield o;
        }
      }
      if (list.objects.length < size) return;
    }
  };
  yield* durchlauf(Math.min(pageSize, MAX_LIMIT));
  const vollstaendig = () => (total === null ? !doppelt : seen.size >= total);
  if (total === null && doppelt) throw unvollstaendig(path, seen.size, null);
  for (const size of NACHLAUF) {
    if (vollstaendig()) return;
    yield* durchlauf(size);
  }
  if (!vollstaendig()) throw unvollstaendig(path, seen.size, total);
}

const unvollstaendig = (path: string, n: number, total: number | null) =>
  new SevdeskApiError(
    total === null
      ? `Liste ${path} unvollständig: Einträge kamen doppelt, sevDesk nennt keine Gesamtzahl. Abruf bitte wiederholen.`
      : `Liste ${path} unvollständig: ${n} von ${total} Einträgen. Abruf bitte wiederholen.`,
    0,
    path,
  );
