import { type Cents, formatEuro, periodLabel, periodsLabel, type VatPeriod } from "@haben/core";

/* Rückfrage vor einer Buchung, nach der eine abgegebene Voranmeldung nicht mehr stimmt (#4413): was sich ändert und was daraus folgt */

/** Eine abgegebene oder vermerkte Voranmeldung, deren Kennzahlen die Buchung ändert */
export interface BetroffeneVoranmeldung extends VatPeriod {
  /** Geschuldete Umsatzsteuer, die dazukommt; bei § 13b UStG und innergemeinschaftlichem Erwerb abzüglich der Vorsteuer daraus */
  umsatzsteuer: Cents;
  /** Vorsteuer aus Rechnungen und Einfuhr, die dazukommt */
  vorsteuer: Cents;
}

/** Mehrere Buchungen auf einmal: je Zeitraum die Summe, der älteste zuerst */
export function zusammenfassen(betroffen: readonly BetroffeneVoranmeldung[]): BetroffeneVoranmeldung[] {
  const jeZeitraum = new Map<string, BetroffeneVoranmeldung>();
  for (const b of betroffen) {
    const label = periodLabel(b);
    const bisher = jeZeitraum.get(label);
    jeZeitraum.set(label, bisher ? { ...bisher, umsatzsteuer: bisher.umsatzsteuer + b.umsatzsteuer, vorsteuer: bisher.vorsteuer + b.vorsteuer } : b);
  }
  return [...jeZeitraum.values()].sort((a, b) => a.year - b.year || a.month - b.month);
}

const mitVorzeichen = (betrag: Cents) => `${betrag > 0 ? "+" : ""}${formatEuro(betrag)}`;

/** „+19,00 € Umsatzsteuer, +3,80 € Vorsteuer“; ändert sich keine Steuer, steht das da */
export function wirkungText({ umsatzsteuer, vorsteuer }: BetroffeneVoranmeldung): string {
  const teile = [umsatzsteuer !== 0 && `${mitVorzeichen(umsatzsteuer)} Umsatzsteuer`, vorsteuer !== 0 && `${mitVorzeichen(vorsteuer)} Vorsteuer`];
  return teile.filter(Boolean).join(", ") || "Steuer unverändert";
}

/**
 * Was zu tun ist, nach der Wirkung auf die Zahllast. Bedingt, weil Haben nur die eigenen Buchungen kennt: Eine außerhalb
 * abgegebene Voranmeldung kann den Betrag schon enthalten.
 * - zu wenig gemeldet (Umsatz fehlte oder Vorsteuer war zu hoch): unverzüglich berichtigen, § 153 Abs. 1 Satz 1 Nr. 1 AO
 * - mehr Vorsteuer: Der Abzug setzt den Besitz der Rechnung voraus (§ 15 Abs. 1 Satz 1 Nr. 1 UStG, UStAE 15.2 Abs. 2 Satz 6). Kam
 *   sie erst nach dem Zeitraum, war die Anmeldung richtig; sonst war zu viel gemeldet, ohne Pflicht nach § 153 AO
 * - weniger Umsatz: zu viel gemeldet
 * - gleiche Steuer, andere Kennzahlen, etwa § 13b UStG mit vollem Vorsteuerabzug
 */
const FOLGEN: readonly { trifftZu: (b: BetroffeneVoranmeldung) => boolean; texte: readonly string[] }[] = [
  {
    trifftZu: ({ umsatzsteuer, vorsteuer }) => umsatzsteuer > 0 || vorsteuer < 0,
    texte: ["Fehlte das in der Voranmeldung, war zu wenig Steuer gemeldet. Berichtige sie dann nach dem Buchen unverzüglich (§ 153 Abs. 1 AO)."],
  },
  {
    trifftZu: ({ vorsteuer }) => vorsteuer > 0,
    texte: [
      "Kam die Rechnung erst nach dem Zeitraum an? Dann war die Voranmeldung richtig, und du musst sie nicht berichtigen. Die Vorsteuer gehört in den " +
        "Zeitraum, in dem du die Rechnung bekommen hast; Haben zählt sie nach dem Belegdatum.",
      "Lag die Rechnung schon vor? Dann kannst du die Voranmeldung berichtigen oder die Vorsteuer in der Jahreserklärung abziehen.",
    ],
  },
  {
    trifftZu: ({ umsatzsteuer }) => umsatzsteuer < 0,
    texte: ["Fehlte das in der Voranmeldung, war zu viel Steuer gemeldet. Du kannst sie berichtigen oder das in der Jahreserklärung ausgleichen."],
  },
  {
    trifftZu: ({ umsatzsteuer, vorsteuer }) => umsatzsteuer === 0 && vorsteuer === 0,
    texte: ["Die Steuer bleibt gleich, aber andere Kennzahlen ändern sich. Prüfe, ob du die Voranmeldung berichtigen musst."],
  },
];

/** Die Absätze der Rückfrage; betreffen sie verschiedene Zeiträume, nennt jeder seine */
export function folgen(betroffen: readonly BetroffeneVoranmeldung[]): string[] {
  return FOLGEN.flatMap(({ trifftZu, texte }) => {
    const eigene = betroffen.filter(trifftZu);
    if (eigene.length === 0) return [];
    return eigene.length === betroffen.length ? texte : texte.map((text) => `${periodsLabel(eigene)}: ${text}`);
  });
}
