import { type SearchResult, searchOptions, type HitGroup } from "./combobox.ts";

/**
 * Die Liste der Kontaktauswahl (`ContactCombobox`) ohne React: was bei leerem Feld und was nach einer Suche dasteht, in
 * welcher Reihenfolge und unter welchen Überschriften.
 */

/** So viele Kontakte stehen höchstens unter „Zuletzt verwendet“ */
export const RECENT_COUNT = 5;

/** Ab so vielen Kontakten der Rolle steht „Zuletzt verwendet“ über der Liste; darunter passt die Liste meist ohne Rollen ins Bild */
export const GROUPS_FROM = 9;

/** So viele Zeilen zeichnet die Liste auf einmal; weitere kommen beim Rollen dazu (OptionList, `chunk`) */
export const CONTACT_CHUNK = 50;

/** Was die Liste von einem Kontakt braucht */
export interface ContactEntry {
  name: string;
  /** Wann der Kontakt zuletzt an einer Rechnung, einem Angebot oder Beleg stand (ISO-Zeitpunkt); null = nie */
  lastUsed?: string | null;
}

const names = new Intl.Collator("de", { sensitivity: "base", numeric: true });

/** A bis Z wie im Telefonbuch: Umlaute bei ihrem Grundbuchstaben, Groß und klein gleich, „K-2“ vor „K-10“ */
export const byName = <T extends ContactEntry>(contacts: readonly T[]): T[] => [...contacts].sort((a, b) => names.compare(a.name, b.name));

/** Die zuletzt verwendeten Kontakte, der neueste zuerst; Kontakte ohne Verwendung fehlen */
export function recentlyUsed<T extends ContactEntry>(contacts: readonly T[], count = RECENT_COUNT): T[] {
  return contacts
    .filter((contact) => contact.lastUsed)
    .sort((a, b) => (b.lastUsed! < a.lastUsed! ? -1 : b.lastUsed! > a.lastUsed! ? 1 : names.compare(a.name, b.name)))
    .slice(0, count);
}

/**
 * Die Liste für die Eingabe. Ohne Suche: oben „Zuletzt verwendet“, darunter alle Kontakte der Rolle von A bis Z; ein
 * zuletzt verwendeter steht so zweimal da, damit die Liste von A bis Z vollständig bleibt. Unter `GROUPS_FROM` Kontakten
 * oder ohne zuletzt verwendeten bleibt es bei der einen Liste ohne Überschrift und ohne Doppelte. Mit Suche: alle Treffer
 * unter „n Treffer“, ohne Begrenzung, denn die Daten sind schon da und die Liste zeichnet stückweise. Die Reihenfolge der
 * Treffer bestimmt `searchOptions`: Treffer am Namensanfang und genau passende Nummern zuerst, sonst A bis Z.
 */
export function contactList<T extends ContactEntry>(
  contacts: readonly T[],
  query: string,
  fields: (contact: T) => (string | null | undefined)[],
  role: "kunde" | "lieferant",
): SearchResult<T> {
  const all = byName(contacts);
  if (query.trim() !== "") {
    const { hits, total } = searchOptions(all, query, fields, Number.POSITIVE_INFINITY);
    return { hits, total, groups: hits.length > 0 ? [{ title: `${total.toLocaleString("de-DE")} Treffer`, count: hits.length }] : [] };
  }
  const lastUsed = recentlyUsed(contacts);
  if (lastUsed.length === 0 || all.length < GROUPS_FROM) return { hits: all, total: all.length };
  const groups: HitGroup[] = [
    { title: "Zuletzt verwendet", count: lastUsed.length },
    { title: role === "kunde" ? "Alle Kunden, A bis Z" : "Alle Lieferanten, A bis Z", count: all.length },
  ];
  return { hits: [...lastUsed, ...all], total: all.length, groups };
}
