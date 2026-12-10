import {
  anteilRoh,
  bruttoAnteile,
  type Cents,
  formatEuro,
  formatHundredths,
  parseEuro,
  PRIVATENTNAHME,
  privatanteilInProzent,
  privatSatz,
  prozentText,
  roundHalfAwayFromZero,
  taxOf,
  type BasisPoints,
  type ExpenseCategory,
  type NettoSteuer,
  type Prozent,
} from "@haben/core";
import { privatSatzHinweis } from "../../../lib/anteil.ts";
import { flaecheAendern, flaecheAusAllocation, flaecheZeileFehler, type FlaecheText } from "./-beleg-flaeche.ts";
import type { Basis, PositionState } from "./-beleg-positionen.ts";
import type { GespeichertePosition } from "./-beleg-laden.ts";

/*
 * Privatanteil einer Position als Unterzeile „davon privat“ (#1975, #2274; docs/adr/privatanteil-rundung.md). Die
 * Position trägt im Formular ihr ganzes Brutto bzw. Netto; die Unterzeile nennt den Prozentsatz, und Haben rechnet daraus
 * die Entnahme nach der Regel der Steuerberatung (bruttoAnteile, B2): privat der kaufmännisch gerundete Anteil am Brutto,
 * seine Steuer der gerundete Anteil an der Steuer der Position, betrieblich der Rest. Gespeichert wird die Entnahme als
 * eigene Position `privatentnahme` mit Verweis (positionenFuerSpeichern), nie ein Prozentsatz.
 *
 * Seit #2623 trägt der Satz bis zu zwei Nachkommastellen (0,01 bis 99,99 %): Gelesen wird er mit privatSatz in core, und
 * wo ein Feld ihn anzeigt, steht er mit Komma (prozentText), nicht als „81.63“.
 *
 * Eine gespeicherte Entnahme behält ihre Beträge (`fest`), bis sich ihr Prozentsatz oder Betrag und Satz der Position
 * ändern: Bloßes Speichern verschiebt so keinen Cent, auch wenn die Steuer der Position laut Beleg anders verteilt ist.
 *
 * Statt des Prozentsatzes lässt sich die Entnahme als Betrag eingeben (`privatBetrag`, Entwurf R3): Er wird gespeichert, wie
 * er eingegeben ist, seine Steuer ist der gerundete Anteil an der Steuer der Position, und das Prozentfeld zeigt den
 * Prozentsatz, der sich daraus ergibt. Das zuletzt bearbeitete Feld gilt; keins rechnet das andere bei jedem Tastendruck um.
 */

/** Kategorien, zu denen es keinen Privatanteil gibt: Anlage und Einfuhrumsatzsteuer buchen ohne Entnahme */
const OHNE_PRIVATANTEIL = new Set(["anlage", "einfuhrumsatzsteuer", PRIVATENTNAHME]);

export const privatanteilMoeglich = (category: ExpenseCategory | "") => !OHNE_PRIVATANTEIL.has(category);

/** Was ins Prozentfeld gehört (#2623): der private Anteil mit höchstens zwei Nachkommastellen */
export const PROZENT_FELD_HINWEIS = "Der private Anteil mit höchstens zwei Nachkommastellen, etwa 81,63.";

/** Netto und Steuer einer Position, wie das Formular sie hat: brutto die Steuer als Brutto minus Netto, netto aus dem Satz */
export function nettoSteuer(p: PositionState, basis: Basis): NettoSteuer | null {
  if (p.net === null) return null;
  if (basis === "netto") return { net: p.net, tax: taxOf(p.net, p.taxRate) };
  const brutto = parseEuro(p.betrag.trim() || "0");
  return brutto === null ? null : { net: p.net, tax: brutto - p.net };
}

/** Die Entnahme einer Unterzeile; null, solange Prozentsatz, eingegebener Privatanteil oder Betrag der Position nicht gelten */
export function entnahme(position: PositionState, anteil: PositionState, basis: Basis): NettoSteuer | null {
  if (anteil.privatBetrag !== null && !anteil.fest) return null;
  const gesamt = nettoSteuer(position, basis);
  if (anteil.fest) {
    const { net, tax } = anteil.fest;
    // In Belegwährung ist nur das Netto der Entnahme gespeichert. Das Brutto muss bei erneuter Eingabe wieder dieses Netto ergeben.
    return { net, tax: tax ?? (gesamt ? bruttoDerEntnahme(gesamt, net, privatSatz(anteil.prozent)) - net : taxOf(net, position.taxRate)) };
  }
  const prozent = privatSatz(anteil.prozent);
  if (prozent === null || gesamt === null) return null;
  return bruttoAnteile(gesamt, prozent).private;
}

/** Brutto bzw. netto der Position, gegen das ein eingegebener Privatanteil steht */
const summeDerPosition = (gesamt: NettoSteuer, basis: Basis) => (basis === "brutto" ? gesamt.net + gesamt.tax : gesamt.net);

/**
 * Entnahme aus einem eingegebenen Betrag: brutto die Steuer als gerundeter Anteil an der Steuer der Position (wie B2, nur
 * vom Betrag statt vom Prozentsatz aus), netto der Betrag als Netto mit seinem Anteil an der Steuer
 */
export function entnahmeAusBetrag(gesamt: NettoSteuer, betrag: Cents, basis: Basis): NettoSteuer {
  const summe = summeDerPosition(gesamt, basis);
  // Ergibt ein ganzer Prozentsatz nach B2 genau diesen Betrag, gilt dessen Aufteilung: Wer den angezeigten Betrag eines
  // Prozentsatzes noch einmal eintippt, verschiebt keinen Cent zwischen Netto und Steuer
  const mitte = roundHalfAwayFromZero((Math.abs(betrag) * 100) / Math.abs(summe));
  for (const k of [mitte, mitte - 1, mitte + 1]) {
    if (k <= 0 || k >= 100) continue;
    const b2 = bruttoAnteile(gesamt, k).private;
    if ((basis === "brutto" ? b2.net + b2.tax : b2.net) === betrag) return b2;
  }
  const steuer = roundHalfAwayFromZero((betrag * gesamt.tax) / summe);
  if (basis === "netto") return { net: betrag, tax: steuer };
  // Wie bruttoAnteile: ohne Vorzeichen gerechnet, die Steuer reicht nie über den Betrag und lässt der Position kein negatives Netto
  const vorzeichen = summe < 0 ? -1 : 1;
  const [b, n, t] = [Math.abs(betrag), Math.abs(gesamt.net), Math.abs(gesamt.tax)];
  const tax = vorzeichen * Math.min(Math.max(Math.abs(steuer), b - n, 0), t, b) + 0;
  return { net: betrag - tax, tax };
}

/** Fehler eines eingegebenen Privatanteils; null, wenn er sich so abspalten lässt oder die Position keinen lesbaren Betrag hat */
export function privatBetragFehler(position: PositionState | undefined, anteil: PositionState, basis: Basis): string | null {
  if (!position || anteil.privatBetrag === null) return null;
  const betrag = parseEuro(anteil.privatBetrag.trim());
  if (betrag === null) return "Trag den Privatanteil als Betrag ein, etwa 14,00.";
  const gesamt = nettoSteuer(position, basis);
  // Ohne lesbaren Betrag meldet die Position selbst den Fehler
  if (gesamt === null) return null;
  const summe = summeDerPosition(gesamt, basis);
  if (summe === 0) return "Trag zuerst den Betrag der Position darüber ein.";
  const privat = entnahmeAusBetrag(gesamt, betrag, basis);
  const zulaessig = summe > 0 ? betrag > 0 && betrag < summe : betrag < 0 && betrag > summe;
  if (!zulaessig || privat.net === 0 || gesamt.net === privat.net) {
    const grenze = summe > 0 ? `über 0 und unter ${formatEuro(summe)}` : `bei einer Gutschrift zwischen 0 und ${formatEuro(summe)}`;
    return `Der Privatanteil liegt ${grenze} ${basis}. Ganz privat? Wähle als Kategorie Privatentnahme.`;
  }
  return null;
}

/**
 * Brutto einer Entnahme, von der nur das Netto feststeht (Fremdwährung: Der Server verteilt die Steuer des Satzes nach
 * Netto neu): der Betrag, den entnahmeAusBetrag zu diesem Netto zerlegt, sonst das Netto mit seinem Anteil an der Steuer
 */
export function bruttoDerEntnahme(gesamt: NettoSteuer, net: Cents, prozent: Prozent | null = null): Cents {
  const schaetzung = gesamt.net === 0 ? net : net + roundHalfAwayFromZero((net * gesamt.tax) / gesamt.net);
  const kandidaten = [schaetzung, schaetzung - 1, schaetzung + 1, schaetzung - 2, schaetzung + 2];
  // Mehrere Bruttobeträge können dasselbe Netto ergeben. Dann hat das Brutto des angezeigten Prozentsatzes Vorrang.
  if (prozent !== null) {
    const anteil = bruttoAnteile(gesamt, prozent).private;
    kandidaten.unshift(anteil.net + anteil.tax);
  }
  const passt = kandidaten.find((b) => b !== 0 && entnahmeAusBetrag(gesamt, b, "brutto").net === net);
  return passt ?? schaetzung;
}

/** Beträge eines eingegebenen Privatanteils für `fest`; null, solange er nicht gilt (privatBetragFehler) */
export function festAusBetrag(position: PositionState, text: string, basis: Basis): NettoSteuer | null {
  const gesamt = nettoSteuer(position, basis);
  const betrag = parseEuro(text.trim());
  if (gesamt === null || betrag === null || privatBetragFehler(position, { ...neuerAnteil(position.key, 0, ""), privatBetrag: text }, basis)) return null;
  return entnahmeAusBetrag(gesamt, betrag, basis);
}

/**
 * Was das Prozentfeld zeigt: den eingegebenen Satz; gilt ein Betrag (eingegeben oder gespeichert), den Satz, der sich aus
 * ihm ergibt, mit zwei Nachkommastellen, wenn er nicht glatt aufgeht (#2623)
 */
export function prozentAnzeige(position: PositionState, anteil: PositionState, basis: Basis, fremd = false): { text: string; ganz: boolean } {
  if (anteil.privatBetrag === null && !(anteil.fest && !anteil.prozent)) return { text: anteil.prozent, ganz: true };
  const gesamt = nettoSteuer(position, basis);
  const privat = entnahme(position, anteil, basis);
  if (!gesamt || !privat) return { text: "", ganz: true };
  const genau = privatanteilInProzent(gesamt, privat, fremd);
  if (genau !== null && genau > 0) return { text: prozentText(genau), ganz: true };
  const summe = fremd ? gesamt.net : gesamt.net + gesamt.tax;
  const teil = fremd ? privat.net : privat.net + privat.tax;
  return { text: summe === 0 ? "" : formatHundredths(roundHalfAwayFromZero((teil * 10_000) / summe)), ganz: false };
}

/** Die Unterzeile einer Position, wenn sie eine hat */
export const anteilVon = (positionen: readonly PositionState[], key: number) => positionen.find((p) => p.parentKey === key);

/** Die Position einer Unterzeile */
export const positionVon = (positionen: readonly PositionState[], anteil: PositionState) => positionen.find((p) => p.key === anteil.parentKey);

/** Neue Unterzeile zu einer Position, mit einem Prozentsatz als Text */
export function neuerAnteil(parentKey: number, key: number, prozent: string, taxRate: BasisPoints = 0): PositionState {
  return {
    key,
    category: PRIVATENTNAHME as ExpenseCategory,
    ownAccountId: "",
    kost1Id: "",
    kost2Id: "",
    description: "",
    // Die Entnahme hat den Satz ihrer Position („wie oben“)
    taxRate,
    betrag: "",
    net: 0,
    parentKey,
    tax: null,
    prozent,
    fest: null,
    privatBetrag: null,
    flaeche: null,
    vorschlag: false,
  };
}

/** Fehler der Unterzeile; null, wenn sie sich so abspalten lässt */
export function anteilFehler(position: PositionState | undefined, anteil: PositionState, basis: Basis): string | null {
  if (!position) return null;
  if (!privatanteilMoeglich(position.category)) return "Zu einer Anlage oder Einfuhrumsatzsteuer gibt es keinen Privatanteil. Entferne ihn.";
  if (anteil.flaeche) {
    const fehler = flaecheZeileFehler(position.category, anteil.flaeche);
    if (fehler) return fehler;
  }
  if (anteil.fest || anteil.privatBetrag !== null) return null;
  const prozent = privatSatz(anteil.prozent);
  if (prozent === null) {
    // 100 % ist keine Unterzeile: Die ganze Position ist dann eine Entnahme
    if (Number(anteilRoh(anteil.prozent).replace(",", ".")) === 100) return "Ganz privat? Wähle als Kategorie Privatentnahme; der Anteil geht darin auf.";
    return privatSatzHinweis(anteil.prozent) ?? "Trag den Privatanteil als Wert von 0,01 bis 99,99 ein.";
  }
  const gesamt = nettoSteuer(position, basis);
  const ohneBetrag = position.betrag.trim() === "" || (gesamt !== null && gesamt.net === 0 && gesamt.tax === 0);
  // Gespeichert würde die beschriebene Position ohne Entnahme, die Flächen gingen verloren
  if (anteil.flaeche && ohneBetrag && position.description.trim() !== "") return "Trag den Betrag der Position ein, dann rechnet die Fläche die Entnahme.";
  // Ohne lesbaren Betrag meldet die Position selbst den Fehler
  if (gesamt === null || (gesamt.net === 0 && gesamt.tax === 0)) return null;
  const privat = bruttoAnteile(gesamt, prozent).private;
  if (privat.net === 0 || gesamt.net - privat.net === 0) {
    return `${anteil.prozent.trim()} % von ${formatEuro(gesamt.net + gesamt.tax)} ergeben gerundet 0 Cent; dafür lässt sich nichts abspalten.`;
  }
  return null;
}

/** Entnahmen je Satz (für die Vorschau der Vorsteuer); null, solange eine nicht gerechnet werden kann */
export function entnahmenJeSatz(
  positionen: readonly PositionState[],
  basis: Basis,
  zaehlt: (p: PositionState) => boolean,
): Map<BasisPoints, NettoSteuer> | null {
  const summe = new Map<BasisPoints, NettoSteuer>();
  for (const anteil of positionen) {
    if (anteil.parentKey === null) {
      // Eine Entnahme ohne Verweis (Altbestand) zählt mit ihren eigenen Beträgen
      if (anteil.category !== PRIVATENTNAHME || !zaehlt(anteil)) continue;
      const eigen = nettoSteuer(anteil, basis);
      if (!eigen) return null;
      const teil = { net: eigen.net, tax: anteil.tax ?? eigen.tax };
      const bisher = summe.get(anteil.taxRate) ?? { net: 0, tax: 0 };
      summe.set(anteil.taxRate, { net: bisher.net + teil.net, tax: bisher.tax + teil.tax });
      continue;
    }
    const position = positionVon(positionen, anteil);
    if (!position || !zaehlt(position)) continue;
    if (anteilFehler(position, anteil, basis) || privatBetragFehler(position, anteil, basis)) return null;
    const teil = entnahme(position, anteil, basis);
    if (!teil) return null;
    const bisher = summe.get(position.taxRate) ?? { net: 0, tax: 0 };
    summe.set(position.taxRate, { net: bisher.net + teil.net, tax: bisher.tax + teil.tax });
  }
  return summe;
}

/** Beschreibung des Vorschlags aus den Firmendaten, etwa „Telefon nutzt man oft auch privat, laut Firmendaten zu 40 %.“ */
export const vorschlagText = (kategorie: string, prozent: Prozent) => `${kategorie} nutzt man oft auch privat, laut Firmendaten zu ${prozentText(prozent)} %.`;

type Formularzeile = { position: GespeichertePosition; anteil: { prozent: string; fest: NettoSteuer; flaeche: FlaecheText | null } | null };

/**
 * Gespeicherte Positionen fürs Formular, mit Netto und Steuer in Belegwährung: jede Entnahme mit Verweis zurück an ihre
 * Position (R1), die dann ihr ganzes Netto trägt, und mit dem Prozentsatz, wenn er die Beträge nach B2 genau ergibt
 * (privatanteilInProzent), sonst mit leerem Feld und festem Betrag. Eine Entnahme ohne Verweis bleibt eine eigene Position
 * Privatentnahme: Eine bewusst ganz private Position sieht genauso aus wie eine Entnahme der Auslesung vor dem Verweis
 * (docs/adr/positionen-parent-id.md). 100 % privat (Position zu 0,00 € mit allem als Entnahme) wird eine Position
 * Privatentnahme. Ergebnis in der Reihenfolge der Formularzeilen: jede Unterzeile direkt unter ihrer Position, auch wenn
 * die Auslesung die Entnahmen ans Ende gesetzt hat.
 */
export function zeilenAusGespeichert(positionen: readonly GespeichertePosition[], fremd = false): Formularzeile[] {
  const istEntnahme = (p: GespeichertePosition) => p.category === PRIVATENTNAHME;
  // Entnahme mit Verweis auf eine Position desselben Satzes; je Position höchstens eine
  const anteilVonPlatz = new Map<number, number>();
  positionen.forEach((p, i) => {
    const von = p.parentId ? p.parentId - 1 : -1;
    const ziel = positionen[von];
    if (istEntnahme(p) && ziel && !istEntnahme(ziel) && ziel.taxRate === p.taxRate && !anteilVonPlatz.has(von)) anteilVonPlatz.set(von, i);
  });
  const zugeordnet = new Set(anteilVonPlatz.values());
  const ohneBetrag = (p: GespeichertePosition) => p.net === 0 && p.tax === 0 && (p.originalNet ?? 0) === 0;
  // Frühere Form mit 100 % ohne Verweis (Migration 0352, Auslesung vor parent_id): im Satz nur Positionen zu 0,00 € und
  // genau eine Entnahme. Sie ist die ganze Position; die Positionen zu 0,00 € fallen weg, ihre Beschreibung geht mit
  const weg = new Set<number>();
  const beschreibung = new Map<number, string>();
  for (const satz of new Set(positionen.map((p) => p.taxRate))) {
    const im = positionen.flatMap((p, i) => (p.taxRate === satz ? [i] : []));
    const frei = im.filter((i) => istEntnahme(positionen[i]!) && !zugeordnet.has(i));
    const betrieb = im.filter((i) => !istEntnahme(positionen[i]!));
    if (
      frei.length !== 1 ||
      ohneBetrag(positionen[frei[0]!]!) ||
      betrieb.length === 0 ||
      !betrieb.every((i) => ohneBetrag(positionen[i]!) && !anteilVonPlatz.has(i))
    )
      continue;
    for (const i of betrieb) weg.add(i);
    if (betrieb.length === 1 && !positionen[frei[0]!]!.description) beschreibung.set(frei[0]!, positionen[betrieb[0]!]!.description);
  }
  return positionen.flatMap((p, i): Formularzeile[] => {
    if (zugeordnet.has(i) || weg.has(i)) return [];
    if (beschreibung.has(i)) return [{ position: { ...p, description: beschreibung.get(i)! }, anteil: null }];
    const e = anteilVonPlatz.has(i) ? positionen[anteilVonPlatz.get(i)!]! : undefined;
    if (!e || ohneBetrag(e)) return [{ position: p, anteil: null }];
    const gesamt = { net: p.net + e.net, tax: p.tax + e.tax };
    // 100 % privat (Auslesung und frühere Form ließen die Position mit 0,00 € stehen): eine Position Privatentnahme
    if (ohneBetrag(p)) {
      const ganz = { ...p, ...gesamt, category: PRIVATENTNAHME, ownAccountId: null, kost1Id: null, kost2Id: null, originalNet: e.originalNet ?? p.originalNet };
      return [{ position: ganz, anteil: null }];
    }
    // Nach Fläche (#2721) gilt der Satz der Fläche, die gespeicherten Beträge bleiben, bis sich etwas ändert
    const flaeche = flaecheAusAllocation(e.allocation);
    const satz = flaeche ? flaecheAendern(flaeche).prozent : null;
    // In Fremdwährung verteilt Haben die Steuer des Satzes erst mit dem Kurs nach Netto; dort zählt nur das Netto
    const prozent = privatanteilInProzent(gesamt, { net: e.net, tax: e.tax }, fremd);
    const text = satz ?? (prozent ? prozentText(prozent) : "");
    return [{ position: { ...p, ...gesamt }, anteil: { prozent: text, fest: { net: e.net, tax: e.tax }, flaeche } }];
  });
}
