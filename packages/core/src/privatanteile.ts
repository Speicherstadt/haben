import { bruttoAnteile, type NettoSteuer } from "./beleg-anteile.ts";
import { roundHalfAwayFromZero, type Cents, type Prozent } from "./money.ts";

/*
 * Der Privatanteil einer Position zurück in Prozent und aus einem Feld gelesen (#2274, aus #2275, #2623): Gespeichert ist
 * die Entnahme als eigene Position mit Netto und Steuer; das Belegformular zeigt sie als Unterzeile „davon privat“ mit dem
 * Prozentsatz. Zurück kommt nur ein ganzer Prozentsatz, und nur wenn er nach der Regel des Abspaltens (bruttoAnteile, #2303)
 * genau diese Beträge ergibt; sonst bleibt der Betrag. Haben sucht keinen Satz mit Nachkommastellen aus den Beträgen: Ein
 * Satz wie 81,63 % öffnet als Betrag, das Prozentfeld zeigt ihn dann mit dem Hinweis „Gilt als Betrag“ (#2623,
 * docs/adr/privatanteil-nachkommastellen.md).
 */

/** Text eines Anteilsfelds ohne Rand und Prozentzeichen, mit „−“ als „-“: „ 81,63 %“ → „81,63“ (#2623) */
export const anteilRoh = (text: string): string => text.trim().replace(/−/g, "-").replace(/\s*%$/, "").trim();

/**
 * Anteil aus einem Feld (#2623): über 0 und unter 100 %, mit einer oder zwei Nachkommastellen, Komma wie Punkt. Mehr
 * Stellen liest Haben nicht, es rundet den Satz nicht selbst; was das Feld dann sagt, steht in privatSatzHinweis
 * (apps/web). null, wenn die Eingabe so kein Anteil ist.
 */
export function privatSatz(text: string): Prozent | null {
  const roh = anteilRoh(text);
  if (!roh) return null;
  const treffer = /^(\d+)(?:,(\d{1,2}))?$/.exec(roh) ?? /^(\d+)\.(\d{1,2})$/.exec(roh);
  if (!treffer) return null;
  const wert = Number(`${treffer[1]}.${treffer[2] ?? "0"}`);
  return wert > 0 && wert < 100 ? wert : null;
}

/**
 * Ganzer Prozentsatz der Entnahme an ihrer Position, nur wenn er nach B2 die Entnahme exakt ergibt (R2); sonst null.
 * `gesamt` ist die Position samt Entnahme (R1). Geprüft werden der gerundete Anteil am Brutto und seine Nachbarn, weil bei
 * kleinen Beträgen die Rundung von Brutto und Steuer den Quotienten um einen Punkt verschiebt (58 + 11 Cent zu 40 % sind
 * 24 + 4 Cent, der Quotient 41 %). `nurNetto`: nur das Netto muss passen, etwa in Fremdwährung, wo je Position nur das Netto
 * in Belegwährung gespeichert ist. Keine Entnahme ist 0 % (R4); eine Position, die ganz privat wäre, hat keinen
 * Wert, weil privatanteilAbspalten 100 % nicht kennt.
 */
export function privatanteilInProzent(gesamt: NettoSteuer, privat: NettoSteuer, nurNetto = false): Prozent | null {
  if (privat.net === 0 && privat.tax === 0) return 0;
  const brutto = gesamt.net + gesamt.tax;
  if (brutto === 0) return null;
  const quotient = (Math.abs(privat.net + privat.tax) * 100) / Math.abs(brutto);
  const mitte = roundHalfAwayFromZero(quotient);
  const kandidaten = [mitte, mitte - 1, mitte + 1, mitte - 2, mitte + 2].filter((k) => k > 0 && k < 100);
  return (
    kandidaten.find((k) => {
      const teile = bruttoAnteile(gesamt, k).private;
      return teile.net === privat.net && (nurNetto || teile.tax === privat.tax);
    }) ?? null
  );
}

/**
 * Entnahme aus einem eingegebenen Betrag: brutto die Steuer als gerundeter Anteil an der Steuer der Position (wie B2, nur
 * vom Betrag statt vom Prozentsatz aus), netto der Betrag als Netto mit seinem Anteil an der Steuer
 */
export function entnahmeAusBetrag(gesamt: NettoSteuer, betrag: Cents, basis: "brutto" | "netto"): NettoSteuer {
  const summe = basis === "brutto" ? gesamt.net + gesamt.tax : gesamt.net;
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

/**
 * Brutto einer Entnahme, von der nur das Netto feststeht (etwa bei einem Beleg in Fremdwährung): der Betrag, den entnahmeAusBetrag zu diesem Netto zerlegt, sonst das Netto mit seinem Anteil an der Steuer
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
