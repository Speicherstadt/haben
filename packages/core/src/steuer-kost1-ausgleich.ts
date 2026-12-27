// Verteilt das Bezahlte einer Rechnung je KOST1, wenn zusammen alles erledigt ist (#4268)

import type { BasisPoints, Cents } from "./money.ts";
import {
  type Kost1Betrag,
  type Kost1JeSatz,
  type Kost1Teil,
  kost1Anteile,
  kost1Negiert,
  kost1Summe,
  korrekturNachKost1,
  nachKost1,
  summeJeKost1,
} from "./steuer-kost1.ts";

type JeSatz = ReadonlyMap<BasisPoints, readonly Kost1Betrag[]>;
type Satzbetrag = readonly [BasisPoints, Cents];

const summe = (betraege: readonly Kost1Betrag[]) => betraege.reduce((bisher, { betrag }) => bisher + betrag, 0);
const minus = (betraege: readonly Kost1Betrag[]) => betraege.map(({ kost1, betrag }) => ({ kost1, betrag: -betrag }));

/** Brutto je KOST1 zu einem Satz, ohne ihn zu allen */
const brutto = (stand: Kost1JeSatz, rate?: BasisPoints): Kost1Betrag[] =>
  (rate === undefined ? [...stand.values()].flat() : (stand.get(rate) ?? [])).map(({ kost1, base, tax }) => ({ kost1, betrag: base + tax }));

/** Je KOST1, was von `betraege` nach Abzug von `davon` bleibt; wem nichts bleibt, der fehlt */
const uebrig = (betraege: readonly Kost1Betrag[], ...davon: (readonly Kost1Betrag[])[]): Kost1Betrag[] => {
  const alle = [...betraege, ...minus(davon.flat())];
  return summeJeKost1(alle, summe(alle)).filter(({ betrag }) => betrag > 0);
};

/** Je KOST1 aus `a` der kleinere Betrag aus beiden */
const kleinere = (a: readonly Kost1Betrag[], b: readonly Kost1Betrag[]): Kost1Betrag[] =>
  a.map(({ kost1, betrag }) => ({ kost1, betrag: Math.min(betrag, summe(b.filter((x) => x.kost1 === kost1))) }));

/** Teilt `betrag` nach `grenze`, zusammen höchstens so viel */
const hoechstens = (betrag: Cents, grenze: readonly Kost1Betrag[]) => nachKost1(Math.min(betrag, summe(grenze)), grenze);

/**
 * Was jede KOST1 zu den zu wenig bezahlten Sätzen (`fehlt`) abgibt: zuerst, wem zu den anderen Sätzen schon mehr `zugefallen` ist als
 * ihr Entgelt, höchstens so viel; den Rest alle, die zu dem Satz etwas berechnet haben. Ist dort mehr erstattet als berechnet, geht das
 * nach ihrem Entgelt dort, sonst nach `gesamt`. Was zu einem späteren Satz nur eine abgeben kann, bleibt ihr dafür vorbehalten: Sonst
 * müsste sie dort mehr abgeben, als ihr zugefallen ist.
 */
function gibtAb(fehlt: readonly Satzbetrag[], entgelt: Kost1JeSatz, zugefallen: readonly Kost1Betrag[], gesamt: readonly Kost1Betrag[]): JeSatz {
  const hat = (rate: BasisPoints) => uebrig(brutto(entgelt, rate));
  const nurSie = ([rate, betrag]: Satzbetrag) =>
    hat(rate).map(({ kost1, betrag: ihrs }) => ({ kost1, betrag: Math.min(ihrs, Math.max(0, betrag - summe(hat(rate)) + ihrs)) }));
  return fehlt.reduce<Map<BasisPoints, Kost1Betrag[]>>((bisher, [rate, betrag], i) => {
    const frei = uebrig(zugefallen, ...bisher.values(), ...fehlt.slice(i + 1).map(nurSie));
    const zuerst = hoechstens(betrag, kleinere(hat(rate), frei));
    const danach = hoechstens(betrag - summe(zuerst), uebrig(hat(rate), zuerst));
    const erstattet = nachKost1(betrag - summe(zuerst) - summe(danach), hat(rate).length > 0 ? hat(rate) : gesamt);
    return bisher.set(rate, [...zuerst, ...danach, ...erstattet]);
  }, new Map());
}

/** Was jede KOST1 aus den zu viel bezahlten Sätzen (`uebrige`) bekommt, zusammen so viel, wie sie `abgibt`: zuerst, was ihr zu dem Satz `zugefallen` ist */
function bekommt(uebrige: readonly Satzbetrag[], abgibt: readonly Kost1Betrag[], zugefallen: (rate: BasisPoints) => readonly Kost1Betrag[]): JeSatz {
  const zuerst = uebrige.reduce<Map<BasisPoints, Kost1Betrag[]>>(
    (bisher, [rate, betrag]) => bisher.set(rate, hoechstens(betrag, kleinere(zugefallen(rate), uebrig(abgibt, ...bisher.values())))),
    new Map(),
  );
  return uebrige.reduce((bisher, [rate, betrag]) => {
    const schon = bisher.get(rate)!;
    return bisher.set(rate, [...schon, ...nachKost1(betrag - summe(schon), uebrig(abgibt, ...bisher.values()))]);
  }, zuerst);
}

/**
 * Das Bezahlte (`stand`) je Satz und KOST1, wenn zusammen alles erledigt ist: Brutto ist gezahlt, was nach Korrekturen und Ausbuchungen
 * zu zahlen bleibt (`entgelt`). Jede KOST1 hat dann brutto genau ihr Entgelt. Je Satz geht das oft nicht auf, vor der Verrechnung behält
 * eine Zahlung die Sätze der Rechnung. Darum zählt zu jedem Satz das Entgelt, auch ein Nachlass (im Minus), und nur was zu einem Satz
 * fehlt, kommt aus dem, was zu einem anderen zu viel bezahlt ist: Wer dort weniger hat (gibtAb), bekommt hier genau so viel mehr (bekommt).
 * Bleibt kein Entgelt, gleichen sich zu viel Bezahltes und zu viel Erstattetes nach der `rechnung` aus.
 *
 * Ist nicht alles erledigt, ist das Ergebnis leer.
 */
export function kost1Ausgleich(stand: Kost1JeSatz, entgelt: Kost1JeSatz, rechnung: Kost1JeSatz): Kost1JeSatz {
  if (summe(brutto(stand)) !== summe(brutto(entgelt))) return new Map();
  const mehr = kost1Summe(stand, kost1Negiert(entgelt)!);
  const jeSatz = [...mehr.keys()].toSorted((a, b) => b - a).map((rate): Satzbetrag => [rate, summe(brutto(mehr, rate))]);
  const uebrige = jeSatz.filter(([, betrag]) => betrag > 0);
  const fehlt = jeSatz.filter(([, betrag]) => betrag < 0).map(([rate, betrag]): Satzbetrag => [rate, -betrag]);
  const zugefallen = (rate: BasisPoints) => uebrig(brutto(mehr, rate));
  const gesamt = [entgelt, rechnung].map((beleg) => uebrig(brutto(beleg))).find((gewichte) => gewichte.length > 0) ?? [];

  const weniger = gibtAb(
    fehlt,
    entgelt,
    uebrige.flatMap(([rate]) => zugefallen(rate)),
    gesamt,
  );
  const dazu = bekommt(uebrige, [...weniger.values()].flat(), zugefallen);
  const verteilt = kost1Anteile(stand).map(({ rate, base, tax }): [BasisPoints, Kost1Teil[]] => {
    const teile = summeJeKost1([...brutto(entgelt, rate), ...(dazu.get(rate) ?? []), ...minus(weniger.get(rate) ?? [])], base + tax);
    const steuer = korrekturNachKost1(tax, teile, rate, 10_000 + rate);
    return [
      rate,
      [...teile.map(({ kost1, betrag }) => ({ kost1, base: betrag, tax: 0 })), ...steuer.map(({ kost1, betrag }) => ({ kost1, base: -betrag, tax: betrag }))],
    ];
  });
  return kost1Summe(new Map(verteilt));
}
