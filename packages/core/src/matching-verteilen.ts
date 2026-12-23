import { GRUND_BETRAG_EXAKT, nenntPosten } from "./matching-gruende.ts";
import { daysBetween, type MatchTransaction, type OpenItem, type Suggestion } from "./matching.ts";

/** Rang eines Treffers, Stelle für Stelle verglichen (`vergleicheRang`); der kleinere steht vorn */
type Rang = readonly (number | string)[];

export function vergleicheRang(a: Rang, b: Rang): number {
  const stelle = a.findIndex((wert, i) => wert !== b[i]);
  return stelle < 0 ? 0 : a[stelle]! < b[stelle]! ? -1 : 1;
}

/** Tage zwischen Buchungstag und Beleg, nach Belegdatum oder Fälligkeit, was näher liegt; nach der Zahlung ein halber mehr */
function abstandZumBeleg({ bookingDate }: MatchTransaction, { date, dueDate }: OpenItem): number {
  const tage = Math.min(...[date, dueDate].flatMap((tag) => (tag ? [daysBetween(tag, bookingDate)] : [])));
  return date > bookingDate ? tage + 0.5 : tage;
}

/**
 * Mehr Punkte zuerst. Bei Gleichstand stehen Belege vor Rechnungen und Voranmeldungen, unter ihnen der mit dem näheren
 * Datum (#3739): Kleine Beträge zahlt man mit der Karte am selben Tag oder kurz danach. Sonst zuerst der ältere Posten.
 */
export const trefferRang = (tx: MatchTransaction, { score, item }: Suggestion): Rang =>
  item.type === "document" ? [-score, 0, abstandZumBeleg(tx, item), item.date] : [-score, 1, 0, item.date];

const schluessel = ({ type, id }: OpenItem) => `${type}:${id}`;

/**
 * Vergibt jeden Posten nur einmal (#3739), aus allen Vorschlägen je Umsatz (`suggestMatches` ohne Grenze): Trifft der
 * beste Vorschlag eines Umsatzes den offenen Betrag genau, fehlt der Posten bei den übrigen. Es gewinnt der Umsatz mit
 * mehr Punkten, bei Gleichstand der nähere Beleg bzw. die ältere Rechnung, danach der ältere Umsatz.
 *
 * Ein Umsatz, der seinen Posten nennt (Nummer, Referenz, Zeitraum), behält alle seine Vorschläge und geht vor, auch wenn
 * ein zweiter denselben nennt: Das kann eine doppelte Zahlung sein, und die soll man sehen. Teilbeträge belegen nichts.
 */
export function verteileVorschlaege<T extends MatchTransaction & { id: string }>(
  alle: readonly { tx: T; vorschlaege: Suggestion[] }[],
): Map<string, Suggestion[]> {
  const nennt = new Set(alle.filter(({ vorschlaege: [bester] }) => bester?.reasons.some(nenntPosten)).map(({ tx }) => tx.id));
  const treffer = alle
    .filter(({ vorschlaege: [bester] }) => bester?.reasons.includes(GRUND_BETRAG_EXAKT))
    .flatMap(({ tx, vorschlaege }) =>
      (nennt.has(tx.id) ? vorschlaege.slice(0, 1) : vorschlaege)
        .filter((vorschlag) => vorschlag.reasons.includes(GRUND_BETRAG_EXAKT))
        .map((vorschlag) => ({ tx, vorschlag, rang: [nennt.has(tx.id) ? 0 : 1, ...trefferRang(tx, vorschlag), tx.bookingDate, tx.id] })),
    )
    .sort((a, b) => vergleicheRang(a.rang, b.rang));

  const vergeben = new Map<string, string>();
  const versorgt = new Set<string>();
  for (const { tx, vorschlag } of treffer) {
    const posten = schluessel(vorschlag.item);
    if (versorgt.has(tx.id) || vergeben.has(posten)) continue;
    vergeben.set(posten, tx.id);
    versorgt.add(tx.id);
  }
  const frei = (tx: T, { item }: Suggestion) => (vergeben.get(schluessel(item)) ?? tx.id) === tx.id;
  return new Map(alle.map(({ tx, vorschlaege }) => [tx.id, nennt.has(tx.id) ? vorschlaege : vorschlaege.filter((v) => frei(tx, v))]));
}
