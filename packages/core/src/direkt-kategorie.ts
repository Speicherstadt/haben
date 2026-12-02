import { classifyTurnover, type Section4Provision } from "./gesamtumsatz.ts";
import { kontoImBuchungsjahr } from "./kontenaenderungen.ts";
import { taxIncluded, type BasisPoints, type Cents } from "./money.ts";
import { outgoingTaxIssues } from "./outgoing-tax-policy.ts";
import {
  ACCOUNT_NAMES,
  ACCOUNTS,
  BELEGKATEGORIEN,
  EXPENSE_CATEGORIES,
  hatEigenschaft,
  kategorieMitKonto,
  kategorienMit,
  side,
  type ExpenseCategory,
  type Kontenrahmen,
  type PostingLine,
} from "./posting.ts";

/*
 * Direkt buchen mit Kategorie und Steuersatz (Roadmap Platz 1, #324): Ein Bankumsatz ohne Beleg geht auf eine Einnahme-
 * oder Ausgabekategorie, nicht frei auf ein Konto mit Steuerschlüssel („Bewusst nicht“ in docs/roadmap.md). EÜR,
 * Voranmeldung und E-Bilanz hängen an den Kategorien und ihren Konten.
 *
 * - Einnahme (Erlöse): Die Umsatzsteuer entsteht bei Soll mit der Leistung (§ 13 Abs. 1 Nr. 1 Buchst. a UStG).
 *   Rechnungspflicht an Privatkunden: § 14 Abs. 2 Satz 2 Nr. 3 UStG (steuerpflichtige Grundstücksleistungen). Haben bucht sie am Tag der Zahlung, bei
 *   Ist- wie bei Soll-Versteuerung: Ohne Rechnung kennt Haben keinen anderen Zeitpunkt, und eine vor der Leistung
 *   vereinnahmte Zahlung ist auch bei Soll im Monat der Zahlung zu versteuern (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG).
 *   Reverse Charge, innergemeinschaftliche Lieferungen und Ausfuhren bleiben im Rechnungsweg. Kleinunternehmer buchen ohne Steuer (§ 19 UStG).
 * - Für steuerfreie Umsätze nach § 4 Nr. 8–29 besteht die Rechnungspflicht nach § 14 Abs. 2 Satz 2 UStG nicht.
 *   https://www.gesetze-im-internet.de/ustg_1980/__14.html
 *   Bei der Direktbuchung nur inländische steuerfreie Umsätze ohne Vorsteuerabzug, dafür die Vorschrift ausdrücklich erfassen.
 * - Nicht steuerbare Einnahme (#1131): Echter Schadenersatz ist kein Entgelt, es fehlt am Leistungsaustausch (UStAE 1.3
 *   Abs. 1 Satz 1 bis 3), etwa die Erstattung einer Plattform für verlorene Ware. Ohne Umsatzsteuer und ohne Kennzahl; in
 *   der EÜR „nicht umsatzsteuerbare Betriebseinnahmen“ (Anleitung Anlage EÜR 2025, Zeile 16). Ob echter Schadenersatz
 *   vorliegt (Satz 4), entscheidet der Nutzer. Als Kleinunternehmer (Zeilen 12 und 13) noch nicht.
 * - Ausgabe: brutto als Aufwand, ohne Vorsteuer. Den Vorsteuerabzug gibt es nur mit einer Rechnung nach §§ 14, 14a UStG
 *   (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 UStG); mit Rechnung gehört die Ausgabe als Beleg unter Belege.
 */

export const EINNAHME_KATEGORIEN = {
  erloese: { label: "Erlöse", hint: "Erlöse aus Lieferungen und Leistungen, z. B. Zahlung eines Privatkunden" },
  nichtSteuerbar: {
    label: "Nicht steuerbare Einnahme (z. B. Schadenersatz)",
    hint: "Echter Schadenersatz oder Entschädigung ohne Leistungsaustausch, z. B. Erstattung einer Plattform für verlorene Ware",
  },
  steuerfrei: {
    label: "Steuerfreie Erlöse (§ 4 Nr. 8–29 UStG)",
    hint: "Inländische steuerfreie Umsätze ohne Vorsteuerabzug, z. B. Heilbehandlung oder Unterricht",
  },
} as const;

export type EinnahmeKategorie = keyof typeof EINNAHME_KATEGORIEN;

/** Ausgabekategorien unter „Direkt buchen“: alle mit der Eigenschaft `direkt` im Steckbrief (kontenplan.ts) */
export const DIREKT_AUSGABE_KATEGORIEN = kategorienMit("direkt");

export type DirektKategorie = EinnahmeKategorie | ExpenseCategory;

/** Kategorie und Steuerangaben einer Direktbuchung */
export interface KategorieAngabe {
  kategorie: DirektKategorie;
  /** Basispunkte; Erlöse 1900 oder 700, als Kleinunternehmer 0; nicht steuerbare Einnahme und Ausgaben immer 0 */
  steuersatz: BasisPoints;
  exemption?: Section4Provision | null;
  ancillary?: boolean | null;
}

export const DIREKT_STEUERSAETZE = [1900, 700] as const;

const istEinnahme = (k: string): k is EinnahmeKategorie => Object.hasOwn(EINNAHME_KATEGORIEN, k);

export function kategorieArt(kategorie: string): "einnahme" | "ausgabe" | null {
  if (istEinnahme(kategorie)) return "einnahme";
  // Die Privatentnahme entsteht nur als Zeile einer Aufteilung (#1975) und ist ohne Beleg nicht buchbar
  return (BELEGKATEGORIEN as readonly string[]).includes(kategorie) ? "ausgabe" : null;
}

/** Auswahl unter „Direkt buchen“: erst die Einnahmen, dann die Ausgabekategorien, die ohne Beleg gehen */
export function direktKategorienFuer(): { value: DirektKategorie; label: string; art: "einnahme" | "ausgabe" }[] {
  return [
    ...(Object.keys(EINNAHME_KATEGORIEN) as EinnahmeKategorie[]).map((value) => ({
      value,
      label: EINNAHME_KATEGORIEN[value].label,
      art: "einnahme" as const,
    })),
    ...DIREKT_AUSGABE_KATEGORIEN.map((value) => ({ value, label: EXPENSE_CATEGORIES[value].label, art: "ausgabe" as const })),
  ];
}

/** Die Buchstaben der geltenden Befreiungen in § 4 UStG. Nicht mehr anwendbare Tatbestände stehen hier nicht. */
const DIREKTE_BEFREIUNGEN: Readonly<Record<string, string>> = {
  "8": "abcdefghi",
  "9": "ab",
  "10": "ab",
  "11": "",
  "11b": "",
  "12": "abc",
  "13": "",
  "14": "abcef",
  "15": "ab",
  "15a": "",
  "15b": "abc",
  "15c": "",
  "16": "abcdefghijklmn",
  "17": "ab",
  "18": "",
  "18a": "",
  "19": "ab",
  "20": "ab",
  "21": "abc",
  "22": "ab",
  "23": "abc",
  "24": "",
  "25": "abcd",
  "26": "ab",
  "27": "ab",
  "28": "",
  "29": "",
};

function direkteBefreiungFehler({ exemption, ancillary, steuersatz }: KategorieAngabe, kleinunternehmer: boolean): string | null {
  if (steuersatz !== 0) return "Steuerfreie Erlöse haben keine Umsatzsteuer.";
  if (!exemption || !Object.hasOwn(DIREKTE_BEFREIUNGEN, exemption.number)) {
    return "Bitte eine Befreiungsvorschrift nach § 4 Nr. 8–29 UStG wählen.";
  }
  const letter = exemption.letter;
  if (letter && (letter.length !== 1 || !DIREKTE_BEFREIUNGEN[exemption.number]!.includes(letter))) {
    return "Der Buchstabe gehört nicht zur gewählten Befreiungsvorschrift.";
  }
  const classification = { kind: "section4", provision: exemption, ancillary: ancillary ?? null } as const;
  if (classifyTurnover({ ...classification, ancillary: false }).decision === "unknown") return "Bitte die Befreiungsvorschrift vollständig angeben.";
  if (classifyTurnover(classification).decision === "unknown") return "Bitte angeben, ob ein Hilfsumsatz vorliegt.";
  return outgoingTaxIssues("steuerfrei", { exemption, ancillary: ancillary ?? null, foreignPlace: null, assetDisposal: false }, kleinunternehmer)[0] ?? null;
}

/** Was eine Direktbuchung auf eine Kategorie verhindert; null = buchbar. kleinunternehmer: Stand am Tag der Zahlung */
export function kategorieFehler(angabe: KategorieAngabe, kleinunternehmer: boolean): string | null {
  const art = kategorieArt(angabe.kategorie);
  if (art === null) return "Diese Kategorie gibt es nicht.";
  if (angabe.kategorie === "steuerfrei") return direkteBefreiungFehler(angabe, kleinunternehmer);
  if (angabe.exemption != null || angabe.ancillary != null) return "Eine Befreiungsvorschrift gehört nur zu steuerfreien Erlösen.";
  if (art === "ausgabe") {
    // Kontoführung und Gebühren hat unter „Direkt buchen“ einen eigenen Eintrag, alle anderen ohne `direkt` brauchen den Beleg
    if (angabe.kategorie === "geldverkehr") return "Bankgebühren bitte als „Kontoführung und Bankgebühren“ buchen.";
    if (!hatEigenschaft(angabe.kategorie, "direkt")) {
      return `„${EXPENSE_CATEGORIES[angabe.kategorie as ExpenseCategory].label}“ geht nur mit Beleg; bitte unter Belege buchen.`;
    }
    if (angabe.steuersatz !== 0) {
      return "Ohne Rechnung gibt es keine Vorsteuer (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 UStG). Mit Rechnung bitte den Beleg unter Belege buchen.";
    }
    return null;
  }
  if (angabe.kategorie === "nichtSteuerbar") {
    if (kleinunternehmer) return "Als Kleinunternehmer lässt sich eine nicht steuerbare Einnahme hier noch nicht buchen.";
    return angabe.steuersatz === 0 ? null : "Eine nicht steuerbare Einnahme hat keine Umsatzsteuer.";
  }
  if (kleinunternehmer) return angabe.steuersatz === 0 ? null : "Als Kleinunternehmer weist du keine Umsatzsteuer aus (§ 19 UStG).";
  if (angabe.steuersatz === 0) {
    return "Bitte eine Kategorie für steuerfreie oder nicht steuerbare Erlöse wählen. Reverse Charge, Ausfuhr und innergemeinschaftliche Lieferung bitte über eine Rechnung buchen.";
  }
  if (!(DIREKT_STEUERSAETZE as readonly number[]).includes(angabe.steuersatz)) return "Der Steuersatz muss 19 % oder 7 % sein.";
  return null;
}

/** Netto und Steuer im Betrag (Vorzeichen wie auf dem Konto); Ausgaben und Kleinunternehmer ohne Steuer */
export function kategorieAnteil(angabe: KategorieAngabe, amount: Cents): { base: Cents; tax: Cents } {
  const tax = kategorieArt(angabe.kategorie) === "einnahme" ? taxIncluded(amount, angabe.steuersatz) : 0;
  return { base: amount - tax, tax };
}

/**
 * Buchung eines Teils eines Bankumsatzes auf eine Kategorie (amount wie auf dem Konto, Eingang positiv). Einnahme: Bank
 * an Erlöse und Umsatzsteuer, die mit der Zahlung fällig ist (kein „nicht fällig“, auch bei Ist); Kleinunternehmer auf
 * die Erlöse nach § 19 UStG. Nicht steuerbare Einnahme: Bank an Schadenersatz, ohne Steuerschlüssel. Ausgabe: Aufwand
 * brutto an Bank. Die Gegenrichtung (Erstattung) dreht die Seiten.
 * Prüft die Angabe nicht gegen den Kleinunternehmer-Stand; das macht der Aufrufer mit kategorieFehler.
 */
export function kategoriePosting(angabe: KategorieAngabe, amount: Cents, kontenrahmen: Kontenrahmen): PostingLine[] {
  const accounts = ACCOUNTS[kontenrahmen];
  const fehler = kategorieFehler(angabe, angabe.kategorie === "erloese" && angabe.steuersatz === 0);
  if (fehler) throw new RangeError(fehler);
  const lines: PostingLine[] = [side(accounts.bank, amount, true, null)];
  if (!istEinnahme(angabe.kategorie)) {
    lines.push(side(EXPENSE_CATEGORIES[angabe.kategorie][kontenrahmen], -amount, true, "keineVSt"));
  } else if (angabe.kategorie === "nichtSteuerbar") {
    lines.push(side(accounts.schadenersatz, amount, false, null));
  } else if (angabe.kategorie === "steuerfrei") {
    lines.push(side(accounts.erloeseSonder.steuerfrei, amount, false, "Steuerfrei"));
  } else if (angabe.steuersatz === 0) {
    lines.push(side(accounts.erloeseSonder.kleinunternehmer, amount, false, "KU"));
  } else {
    const rate = angabe.steuersatz as (typeof DIREKT_STEUERSAETZE)[number];
    const { base, tax } = kategorieAnteil(angabe, amount);
    const code = rate === 1900 ? "USt19" : "USt7";
    lines.push(side(accounts.erloese[rate], base, false, code), side(accounts.ust[rate], tax, false, code));
  }
  return lines.filter((line) => line.debit !== 0 || line.credit !== 0);
}

/** Kurzer Text für Buchungstext und Anzeige: „Erlöse 19 %“, „Erlöse (Kleinunternehmer)“, „Nicht steuerbare Einnahme“, „Telefon“ */
export function kategorieText(angabe: KategorieAngabe): string {
  if (!istEinnahme(angabe.kategorie)) return EXPENSE_CATEGORIES[angabe.kategorie]?.label ?? angabe.kategorie;
  if (angabe.kategorie === "nichtSteuerbar") return "Nicht steuerbare Einnahme";
  if (angabe.kategorie === "steuerfrei") {
    const vorschrift = angabe.exemption;
    return vorschrift ? `Steuerfreie Erlöse (§ 4 Nr. ${vorschrift.number}${vorschrift.letter ? ` ${vorschrift.letter}` : ""})` : "Steuerfreie Erlöse";
  }
  const label = EINNAHME_KATEGORIEN[angabe.kategorie].label;
  return angabe.steuersatz === 0 ? `${label} (Kleinunternehmer)` : `${label} ${angabe.steuersatz / 100} %`;
}

/**
 * Aufladung eines Guthabens (#1356): Eine Zahlung ohne Beleg an einen Anbieter, bei dem das Geld als Guthaben liegt und
 * erst über eine spätere Rechnung verbraucht wird (etwa die Aufladung eines Mobilfunk-Guthabens). Bei der EÜR ist sie
 * im Monat der Zahlung Betriebsausgabe (§ 11 Abs. 2 EStG). Die Aufladung selbst trägt keine Umsatzsteuer: Beim
 * Mehrzweck-Gutschein unterliegt die vorangegangene Übertragung nicht der Umsatzsteuer (§ 3 Abs. 15 UStG); die Vorsteuer
 * entsteht erst mit der Rechnung über die Leistung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 UStG). Beim Einzweck-Gutschein ist schon die
 * Aufladung die Leistung (§ 3 Abs. 14 UStG) — dann der Weg über Belege. Gebucht wird wie „Direkt buchen“ auf eine
 * Ausgabekategorie: Bank gegen Aufwandskonto, kein Beleg.
 */
export const AUFLADUNG = {
  /** Schlüssel der Zuordnungsart in Zuordnung, Journal und Angebot */
  kind: "aufladung",
  /** Bezeichnung der Zuordnungsart in Listen, Abgleich und Auswertungen */
  label: "Guthaben aufladen, Ausgabe ohne Vorsteuer",
  /** Kurztext im Zuordnungsdialog und im Buchungstext */
  text: "Aufladung Guthaben",
} as const;

/** Was eine Aufladung verhindert; null = buchbar. Sie ist immer eine Ausgabe und trägt nie einen Steuersatz. */
export function aufladungFehler(angabe: KategorieAngabe): string | null {
  if (kategorieArt(angabe.kategorie) !== "ausgabe") return "Eine Aufladung ist eine Ausgabe; bitte eine Ausgabekategorie wählen.";
  if (angabe.steuersatz !== 0) {
    return "Eine Aufladung trägt keine Vorsteuer, weil sie selbst nicht der Umsatzsteuer unterliegt (§ 3 Abs. 15 UStG); sie entsteht erst mit der Rechnung über die Leistung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 UStG).";
  }
  return kategorieFehler(angabe, false);
}

/** Buchung einer Aufladung: Bruttobetrag als Aufwand ohne Vorsteuer, Bank gegen das Konto der Ausgabekategorie */
export function aufladungPosting(angabe: KategorieAngabe, amount: Cents, kontenrahmen: Kontenrahmen): PostingLine[] {
  const fehler = aufladungFehler(angabe);
  if (fehler) throw new RangeError(fehler);
  return kategoriePosting(angabe, amount, kontenrahmen);
}

/** Wie `kategorieText`, nur für die Oberfläche: Ausgaben mit der Nummer des Kontos („6805 · Telefon“, #1438); der Buchungstext bleibt bei `kategorieText` */
export function kategorieAnzeige(angabe: KategorieAngabe, kontenrahmen: Kontenrahmen): string {
  return istEinnahme(angabe.kategorie) ? kategorieText(angabe) : kategorieMitKonto(kontenrahmen, angabe.kategorie);
}

/** Die Kategorien der Auswahl „Direkt buchen“ mit der Nummer des Kontos vor der Bezeichnung der Ausgaben (#1438); Einnahmen bleiben ohne */
export function kategorienMitKonto(kategorien: ReturnType<typeof direktKategorienFuer>, kontenrahmen: Kontenrahmen): ReturnType<typeof direktKategorienFuer> {
  return kategorien.map((k) => (k.art === "ausgabe" ? { ...k, label: kategorieMitKonto(kontenrahmen, k.value) } : k));
}

/** Eine Zeile des Buchungsvorschlags in der Bankliste (#1440): Konto mit Nummer, Betrag mit Vorzeichen wie auf dem Bankkonto, Steuer */
export interface VorschlagZeile {
  konto: string;
  kontoName: string;
  /** Einnahme positiv, Ausgabe negativ; die Bankzeile selbst fehlt, sie ist der Umsatz */
  betrag: Cents;
  /** „19 %“, „7 %“, „ohne“ (Kleinunternehmer, nicht steuerbar, Ausgabe ohne Vorsteuer) */
  steuer: string;
}

const STEUER_ANZEIGE: Partial<Record<string, string>> = { USt19: "19 %", USt7: "7 %" };

/**
 * Was Direkt buchen auf eine Kategorie bucht, als Zeilen für die Oberfläche; die Umsatzsteuer steht als eigene Zeile. Mit
 * dem Konto des Buchungsjahres, wie es beim Buchen ins Journal kommt (kontenaenderungen.ts): Kleinunternehmererlöse für
 * 2024 auf dem Konto von 2024.
 */
export function kategorieVorschlag(angabe: KategorieAngabe, amount: Cents, kontenrahmen: Kontenrahmen, jahr: number): VorschlagZeile[] {
  const bank = ACCOUNTS[kontenrahmen].bank;
  const aufwandskonto = istEinnahme(angabe.kategorie) ? null : EXPENSE_CATEGORIES[angabe.kategorie as ExpenseCategory][kontenrahmen];
  return kategoriePosting(angabe, amount, kontenrahmen)
    .filter((line) => line.account !== bank)
    .map((line) => {
      const konto = kontoImBuchungsjahr(kontenrahmen, line.account, jahr, "allocation");
      return {
        konto,
        // Das Aufwandskonto einer Kategorie steht nicht in ACCOUNT_NAMES; dort gilt die Bezeichnung der Kategorie
        kontoName: ACCOUNT_NAMES[kontenrahmen][konto] ?? (aufwandskonto === line.account ? kategorieText(angabe) : ""),
        betrag: line.credit - line.debit,
        steuer: (line.taxCode && STEUER_ANZEIGE[line.taxCode]) || "ohne",
      };
    });
}
