import type { Cents } from "./money.ts";
import { mehrereTeilleistungsmonate, teilleistungsmonate } from "./steuer13b-teilleistungen.ts";

/**
 * Leistungsdatum eines Belegs (#693, #694, #622).
 *
 * „Ausgeführt am“ ist der letzte Tag des Leistungszeitraums. Steht nur der Anfang („Leistung von“), gilt dieser Tag;
 * ohne Angabe das Beleg- bzw. Rechnungsdatum. Eine Stelle für alle, die das Datum brauchen: Vorsteuerzuordnung am Beleg,
 * Umsatzsteuer der Ausgangsrechnung im Monat der Leistung und der Umrechnungskurs (bei Belegen siehe kursdatumBeleg).
 *
 * Bestehende Belege haben kein Leistungsdatum; sie zählen damit unverändert nach Belegdatum.
 */
export interface Leistungsangabe {
  /** Beleg- bzw. Rechnungsdatum (YYYY-MM-DD) */
  belegdatum: string;
  /** Erster Tag des Leistungszeitraums, optional */
  leistungVon?: string | null;
  /** Letzter Tag des Leistungszeitraums, optional */
  leistungBis?: string | null;
  /** Häkchen „Teilleistungen je Monat“ bei § 13b Abs. 1 (#2182); fehlt = nein */
  teilleistungen13b?: boolean;
}

/** Tag, an dem die Leistung ausgeführt wurde; Grundlage der Vorsteuer- und Umsatzsteuerzuordnung */
export function leistungsdatum({ belegdatum, leistungVon, leistungBis }: Leistungsangabe): string {
  return leistungBis ?? leistungVon ?? belegdatum;
}

/**
 * Beim Buchen ist die Leistung noch nicht ausgeführt: Das Leistungsdatum liegt nach dem Belegdatum. Die Vorsteuer ist
 * dann noch nicht abziehbar (§ 15 Abs. 1 Satz 1 Nr. 1 UStG, beide Voraussetzungen müssen erfüllt sein), außer für einen
 * vorher gezahlten Anteil (UStAE 15.3 Abs. 1 Satz 2). Der Vergleich läuft über die Schreibweise, nicht über Zahlen.
 */
export function leistungNichtAusgefuehrt(angabe: Leistungsangabe): boolean {
  return leistungsdatum(angabe).localeCompare(angabe.belegdatum) > 0;
}

/**
 * Datum, nach dessen Monat ein Eingangsbeleg in Fremdwährung umgerechnet wird (§ 16 Abs. 6 Satz 1 UStG, #2093): der Tag
 * der Leistung, wenn sie am oder vor dem Belegdatum ausgeführt war. Liegt sie danach (Vorauszahlung, Jahresabo), nennt
 * das Gesetz den Monat der Zahlung; den kennt Haben beim Buchen nicht, meist ist es der Belegmonat, also das Belegdatum.
 * Das gilt auch für § 13b mit Leistung nach dem Belegmonat (#2181): Die Steuer steht dann mit dem Kurs des Belegs auf den
 * Parkkonten, die Umbuchung zur Ausführung oder Zahlung rechnet nicht neu um.
 * Beim innergemeinschaftlichen Erwerb der Monat, in dem die Erwerbsteuer entsteht (buchungstagBeleg, #2139): Das Gesetz
 * nennt für den Erwerb keine Leistung; der Kurs zum Zeitpunkt des Steueranspruchs (Art. 91 Abs. 2 MwStSystRL, wie
 * UStAE 18a.3 Abs. 3 Satz 2 bei der Lieferung) hält Kurs und Voranmeldung im selben Monat. Bucht Haben den Beleg doch
 * zum Belegdatum (Tag nicht buchbar, ohne Kreditor bei DATEV-Personenkonten), bleibt der Kurs der Entstehung: Er folgt dem
 * Gesetz, nicht dem Buchungstag. Ausgangsrechnungen nehmen immer das Leistungsdatum (#694).
 */
export function kursdatumBeleg(angabe: Leistungsangabe & { reverseCharge?: string | null }): string {
  if (angabe.reverseCharge === "ig_erwerb") return buchungstagBeleg(angabe);
  if (leistungNichtAusgefuehrt(angabe)) return angabe.belegdatum;
  return leistungsdatum(angabe);
}

/** Letzter Tag des Monats, der `monate` nach dem Monat von `datum` liegt (JJJJ-MM-TT) */
function monatsende(datum: string, monate = 0): string {
  const ende = new Date(Date.UTC(Number(datum.slice(0, 4)), Number(datum.slice(5, 7)) + monate, 0));
  return ende.toISOString().slice(0, 10);
}

/** Rechnung über eine innergemeinschaftliche Lieferung, spätestens das Ende des Folgemonats (§ 18b Satz 2,
 * § 18a Abs. 8 UStG). Eine vorab ausgestellte Rechnung meldet die Lieferung erst bei ihrer Ausführung. */
export function meldetagIgLieferung(rechnungsdatum: string, lieferdatum: string): string {
  if (rechnungsdatum < lieferdatum) return lieferdatum;
  const frist = monatsende(lieferdatum, 1);
  return rechnungsdatum > frist ? frist : rechnungsdatum;
}

/**
 * Buchungstag eines Eingangsbelegs: der Tag, an dem seine Steuer entsteht. Meist das Belegdatum; bei § 13b als
 * Leistungsempfänger (#2137) für eine sonstige Leistung aus dem übrigen Gemeinschaftsgebiet der Ablauf des Monats der
 * Leistung (§ 13b Abs. 1 UStG), aus dem Drittland die Rechnung, spätestens der Ablauf des Monats nach der Leistung (§ 13b
 * Abs. 2 Nr. 1, UStAE 13b.12 Abs. 1); beim innergemeinschaftlichen Erwerb ebenso die Rechnung, spätestens der Ablauf des
 * Monats nach der Lieferung (§ 13 Abs. 1 Nr. 6 UStG, #2139). Ohne Leistungszeitraum oder mit einer Leistung nach dem
 * Belegdatum bleibt es beim Belegdatum. Liegt die EU-Leistung dann in einem späteren Monat, entsteht die Steuer erst mit
 * dessen Ablauf, bei Zahlung vorher insoweit mit Ablauf des Monats der Zahlung (§ 13b Abs. 4 Satz 2): Die Buchung zum
 * Belegdatum parkt sie, und eine Umbuchung bringt sie in ihren Monat (steuerWartetAufAusfuehrung, #2181). Liegt der Tag im
 * Monat des Belegdatums, gilt das Belegdatum; vordatiert wird nie.
 */
export function buchungstagBeleg(angabe: Leistungsangabe & { reverseCharge?: string | null }): string {
  const { belegdatum, reverseCharge } = angabe;
  // Teilleistungen je Monat (#2182): die erste entsteht mit Ablauf ihres Monats, die übrigen bringen Freigaben je Monat
  if (teilleistungenJeMonat(angabe)) {
    const erste = teilleistungsmonate(angabe.leistungVon!, angabe.leistungBis!)[0]!;
    return erste.localeCompare(belegdatum) < 0 ? erste : belegdatum;
  }
  // Nur wer die Steuer selbst schuldet (eu, drittland, bau, ig_erwerb), hat einen eigenen Zeitpunkt
  if (!reverseCharge || leistungNichtAusgefuehrt(angabe)) return belegdatum;
  const spaetestens = monatsende(leistungsdatum(angabe), reverseCharge === "eu" ? 0 : 1);
  // Datumsangaben JJJJ-MM-TT: der Vergleich der Schreibweise ordnet sie; Math.min geht für Text nicht
  return spaetestens.localeCompare(belegdatum) < 0 ? spaetestens : belegdatum;
}

/**
 * Gilt das Häkchen „Teilleistungen je Monat“ (#2182)? Nur bei einer EU-Leistung nach § 13b Abs. 1 mit Leistungszeitraum,
 * dessen Teilleistungen in mehr als einem Monat enden; sonst ändert es nichts und der Beleg zählt wie ohne.
 */
export function teilleistungenJeMonat(angabe: Leistungsangabe & { reverseCharge?: string | null }): boolean {
  return angabe.teilleistungen13b === true && angabe.reverseCharge === "eu" && mehrereTeilleistungsmonate(angabe.leistungVon, angabe.leistungBis);
}

/** Was am Beleg darüber entscheidet, ob seine Vorsteuer bis zur Ausführung wartet */
export interface WarteAngabe {
  belegdatum: string | null;
  leistungVon?: string | null;
  leistungBis?: string | null;
  /** Häkchen „Teilleistungen je Monat“ bei § 13b Abs. 1 (#2182) */
  teilleistungen13b?: boolean;
  reverseCharge: string | null;
  category: string | null;
  gross: Cents;
  erstattetBezahltes: boolean;
}

/**
 * Wartet die Vorsteuer dieses Eingangsbelegs bis zur Ausführung der Leistung (§ 15 Abs. 1 Satz 1 Nr. 1 UStG)? Nur bei
 * einem Leistungsdatum nach dem Belegdatum. § 13b, innergemeinschaftlicher Erwerb und Einfuhrumsatzsteuer haben ihren
 * eigenen Zeitpunkt; eine Gutschrift berichtigt nach § 17 Abs. 1 UStG im Zeitraum der Änderung, also nach Belegdatum
 * bzw. mit dem Ausgleich („erstattet bereits Bezahltes“). Die Zahlungsart prüft der Aufrufer.
 */
export function vorsteuerWartetAufAusfuehrung(b: WarteAngabe): boolean {
  return steuerWartetAufAusfuehrung(b) === "vorsteuer";
}

/**
 * Was an diesem Eingangsbeleg bis zur Ausführung der Leistung wartet: „vorsteuer“ wie bei vorsteuerWartetAufAusfuehrung
 * (#693), „13b“ bei einer sonstigen Leistung aus dem übrigen Gemeinschaftsgebiet (§ 13b Abs. 1 UStG), die in einem Monat
 * nach dem Belegmonat ausgeführt wird (#2181): Die Steuer entsteht mit Ablauf des Monats der Leistung, wird vorher
 * gezahlt, insoweit mit Ablauf des Monats der Zahlung (§ 13b Abs. 4 Satz 2 UStG, UStAE 13b.12 Abs. 3); die Vorsteuer daraus
 * im selben Zeitraum (§ 15 Abs. 1 Satz 1 Nr. 4 UStG). Liegt die Leistung im Belegmonat, ändert das Warten nichts am Monat;
 * dann bleibt es beim Belegdatum. Drittland (Abs. 2: mit der Rechnung), Erwerb und Gutschrift haben ihren eigenen
 * Zeitpunkt. Mit dem Häkchen „Teilleistungen je Monat“ (#2182) wartet die Steuer nach § 13b unabhängig vom Belegdatum: Sie
 * entsteht je Teilleistung zum Monatsende, eine Rechnung danach ändert daran nichts (teilleistungenJeMonat). Die
 * Zahlungsart prüft der Aufrufer.
 */
export function steuerWartetAufAusfuehrung(b: WarteAngabe): "vorsteuer" | "13b" | null {
  if (!b.belegdatum) return null;
  if (b.erstattetBezahltes || b.gross < 0 || b.category === "einfuhrumsatzsteuer") return null;
  const angabe = { belegdatum: b.belegdatum, leistungVon: b.leistungVon, leistungBis: b.leistungBis };
  if (teilleistungenJeMonat({ ...angabe, reverseCharge: b.reverseCharge, teilleistungen13b: b.teilleistungen13b })) return "13b";
  if (!leistungNichtAusgefuehrt(angabe)) return null;
  if (!b.reverseCharge) return "vorsteuer";
  // Monatsvergleich über die Schreibweise JJJJ-MM
  if (b.reverseCharge === "eu" && leistungsdatum(angabe).slice(0, 7) > b.belegdatum.slice(0, 7)) return "13b";
  return null;
}

/** Tag, an dem die Steuer nach § 13b Abs. 1 UStG ohne Zahlung vorher entsteht: Ablauf des Monats der Leistung (#2181) */
export function ausfuehrungstag13b(angabe: Leistungsangabe): string {
  return monatsende(leistungsdatum(angabe));
}
