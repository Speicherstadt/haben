/** Angaben des Betreibers einer gehosteten Instanz (#949); jede Angabe fehlt für sich, wenn ihre Variable nicht gesetzt ist */
export interface Betreiber {
  name: string | null;
  supportUrl: string | null;
  impressumUrl: string | null;
  datenschutzUrl: string | null;
}

export interface BetreiberLink {
  /** Sprechender Linktext: Das Ziel steht nur in der Adresse des Betreibers */
  text: string;
  url: string;
}

/**
 * Die gesetzten Links in fester Reihenfolge. Der Server lässt nur https zu (env.ts); hier fällt jede andere Adresse
 * trotzdem weg, damit nie ein `javascript:`-Ziel als href im Dokument steht.
 */
export function betreiberLinks(betreiber: Betreiber): BetreiberLink[] {
  const alle: [string, string | null][] = [
    ["Support", betreiber.supportUrl],
    ["Impressum", betreiber.impressumUrl],
    ["Datenschutz", betreiber.datenschutzUrl],
  ];
  return alle.flatMap(([text, url]) => (url && /^https:\/\//i.test(url) ? [{ text, url }] : []));
}
