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
 * Datum (#3739): Kleine Beträge zahlt man mit der Karte am selben Tag oder kurz danach. Sonst zuerst der ältere Posten;
 * eine Zahlung vor der Rechnung steht hinter jeder späteren, bleibt als Vorkasse aber möglich.
 */
export const trefferRang = (tx: MatchTransaction, { score, item }: Suggestion): Rang =>
  item.type === "document" ? [-score, 0, abstandZumBeleg(tx, item), item.date] : [-score, 1, tx.bookingDate < item.date ? 1 : 0, item.date];

const schluessel = ({ type, id }: OpenItem) => `${type}:${id}`;
const istExakt = ({ reasons }: Suggestion) => reasons.includes(GRUND_BETRAG_EXAKT);

type Umsatz = MatchTransaction & { id: string };
type MitVorschlaegen<T> = { tx: T; vorschlaege: Suggestion[] };
/** Welcher Umsatz welchen Posten bekommt; `genannt`, wenn er ihn selbst nennt */
type Vergabe<T> = { tx: T; vorschlag: Suggestion; vorschlaege: Suggestion[]; genannt: boolean };

/** Jeder Posten und jeder Umsatz einmal: zuerst wer seinen Posten nennt, dann nach `trefferRang`, dann der ältere Umsatz */
function vergib<T extends Umsatz>(alle: readonly MitVorschlaegen<T>[]): Vergabe<T>[] {
  const treffer = alle
    .filter(({ vorschlaege: [bester] }) => bester && istExakt(bester))
    .flatMap(({ tx, vorschlaege }) => {
      const genannt = vorschlaege[0]!.reasons.some(nenntPosten);
      return (genannt ? vorschlaege.slice(0, 1) : vorschlaege)
        .filter(istExakt)
        .map((vorschlag) => ({ tx, vorschlag, vorschlaege, genannt, rang: [genannt ? 0 : 1, ...trefferRang(tx, vorschlag), tx.bookingDate, tx.id] }));
    })
    .sort((a, b) => vergleicheRang(a.rang, b.rang));
  const vergeben = new Set<string>();
  return treffer.filter(({ tx, vorschlag }) => {
    const beide = [`tx:${tx.id}`, schluessel(vorschlag.item)];
    if (beide.some((wert) => vergeben.has(wert))) return false;
    for (const wert of beide) vergeben.add(wert);
    return true;
  });
}

/**
 * Gleich hohe Belege in der Reihenfolge der Umsätze: Bucht die Bank immer einen Tag später, nähme sonst jeder Umsatz den
 * Beleg vom selben Tag, und der älteste Beleg bliebe für den letzten Umsatz übrig. Getauscht wird nur, wenn dabei keiner
 * der beiden Umsätze Punkte verliert.
 */
function entkreuze<T extends Umsatz>(vergaben: Vergabe<T>[]): void {
  const belege = vergaben.filter(({ vorschlag, genannt }) => !genannt && vorschlag.item.type === "document");
  for (const betrag of new Set(belege.map(({ vorschlag }) => vorschlag.item.open))) {
    const gruppe = belege
      .filter(({ vorschlag }) => vorschlag.item.open === betrag)
      .sort((a, b) => vergleicheRang([a.tx.bookingDate, a.tx.id], [b.tx.bookingDate, b.tx.id]));
    for (const [i, frueh] of gruppe.entries()) {
      for (const spaet of gruppe.slice(i + 1)) {
        if (frueh.vorschlag.item.date <= spaet.vorschlag.item.date) continue;
        const fuerFrueh = frueh.vorschlaege.find(({ item }) => item === spaet.vorschlag.item);
        const fuerSpaet = spaet.vorschlaege.find(({ item }) => item === frueh.vorschlag.item);
        if (!fuerFrueh || !fuerSpaet || fuerFrueh.score < frueh.vorschlag.score || fuerSpaet.score < spaet.vorschlag.score) continue;
        frueh.vorschlag = fuerFrueh;
        spaet.vorschlag = fuerSpaet;
      }
    }
  }
}

/**
 * Vergibt jeden Posten nur einmal (#3739), aus allen Vorschlägen je Umsatz (`suggestMatches` ohne Grenze): Trifft der
 * beste Vorschlag eines Umsatzes den offenen Betrag genau, fehlt der Posten bei den übrigen (`vergib`, `entkreuze`).
 *
 * Ein Umsatz, der seinen Posten nennt (Nummer, Referenz, Zeitraum), behält alle seine Vorschläge und geht vor, auch wenn
 * ein zweiter denselben nennt: Das kann eine doppelte Zahlung sein, und die soll man sehen. Teilbeträge und Zahlungen mit
 * Skonto oder Kursdifferenz belegen nichts, behalten den Posten aber, wenn sie besser passen als der genaue Betrag.
 */
export function verteileVorschlaege<T extends Umsatz>(alle: readonly MitVorschlaegen<T>[]): Map<string, Suggestion[]> {
  const vergaben = vergib(alle);
  entkreuze(vergaben);
  const jeUmsatz = new Map(vergaben.map((vergabe) => [vergabe.tx.id, vergabe]));
  const jePosten = new Map(vergaben.map((vergabe) => [schluessel(vergabe.vorschlag.item), vergabe]));
  const bleibt = (vorschlag: Suggestion) => {
    const andere = jePosten.get(schluessel(vorschlag.item));
    return !andere || (!andere.genannt && !istExakt(vorschlag) && vorschlag.score > andere.vorschlag.score);
  };
  return new Map(
    alle.map(({ tx, vorschlaege }) => {
      if (vorschlaege[0]?.reasons.some(nenntPosten)) return [tx.id, vorschlaege];
      const eigener = jeUmsatz.get(tx.id)?.vorschlag;
      return [tx.id, [...(eigener ? [eigener] : []), ...vorschlaege.filter(bleibt)]];
    }),
  );
}
