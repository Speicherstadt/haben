import type { Beschaeftigungsart } from "./lohnabrechnung/index.ts";
import { type Cents, roundHalfAwayFromZero } from "./money.ts";
import { ACCOUNTS } from "./kontenplan.ts";
import type { Kontenrahmen, PostingLine } from "./posting.ts";
import { isKapitalgesellschaft, type Rechtsform } from "./rechtsform.ts";

/*
 * Buchung einer festgeschriebenen Lohnabrechnung (docs/lohn-buchung.md): Aufwand brutto und Aufwand des Arbeitgebers
 * an die Verbindlichkeiten gegenüber Beschäftigtem, Finanzamt und Einzugsstelle. Bezahlt werden sie im Bankabgleich
 * (Zuordnungen „Lohn/Gehalt“, „Lohnsteuer an das Finanzamt“, „SV-Beiträge“, posting.ts).
 *
 * Konten aus dem DATEV-Kontenrahmen 2026, am Original geprüft (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175):
 * - SKR03 4120 / SKR04 6020 „Gehälter“, 4124 / 6024 „Geschäftsführergehälter der GmbH-Gesellschafter“,
 *   4130 / 6110 „Gesetzliche soziale Aufwendungen“;
 * - Minijob: 4195 / 6035 „Löhne für Minijobs“, 4194 / 6036 „Pauschale Steuer für Minijobber“, 4144 / 6171 „Soziale
 *   Abgaben für Minijobber“. Der Plan nannte 4190 / 6030 „Aushilfslöhne“ und 4199 / 6040 „Pauschale Steuer für
 *   Aushilfen“; der Kontenrahmen 2026 hat für Minijobs eigene Konten, und die E-Bilanz fragt sie getrennt ab
 *   (Mussfeld „Löhne und Gehälter für Minijobs“);
 * - SKR03 1740 / SKR04 3720 „Verbindlichkeiten aus Lohn und Gehalt“, 1741 / 3730 „Verbindlichkeiten aus Lohn- und
 *   Kirchensteuer“, 1742 / 3740 „Verbindlichkeiten im Rahmen der sozialen Sicherheit“. Achtung: SKR03 3730 ist
 *   „Erhaltene Skonti“ (ACCOUNTS.skontiErhalten), nur SKR04 3730 ist die Lohnsteuer.
 *
 * Die einheitliche Pauschsteuer im Minijob zieht die Deutsche Rentenversicherung Knappschaft-Bahn-See mit den Beiträgen ein
 * (§ 40a Abs. 6 Satz 1 EStG, https://www.gesetze-im-internet.de/estg/__40a.html); sie steht deshalb mit den Beiträgen auf
 * dem Konto der sozialen Sicherheit, nicht bei der Lohnsteuer.
 */

export const LOHN_KONTEN = {
  SKR03: {
    gehaelter: "4120",
    ggf: "4124",
    minijob: "4195",
    minijobPauschsteuer: "4194",
    sozial: "4130",
    minijobSozial: "4144",
    verbLohn: "1740",
    verbLohnsteuer: "1741",
    verbSv: "1742",
  },
  SKR04: {
    gehaelter: "6020",
    ggf: "6024",
    minijob: "6035",
    minijobPauschsteuer: "6036",
    sozial: "6110",
    minijobSozial: "6171",
    verbLohn: "3720",
    verbLohnsteuer: "3730",
    verbSv: "3740",
  },
} as const satisfies Record<Kontenrahmen, Record<string, string>>;

export const LOHN_KONTO_NAMEN: Record<Kontenrahmen, Record<string, string>> = {
  SKR03: {
    "4120": "Gehälter",
    "4124": "Geschäftsführergehälter der GmbH-Gesellschafter",
    "4130": "Gesetzliche soziale Aufwendungen",
    "4144": "Soziale Abgaben für Minijobber",
    "4194": "Pauschale Steuer für Minijobber",
    "4195": "Löhne für Minijobs",
    "1740": "Verbindlichkeiten aus Lohn und Gehalt",
    "1741": "Verbindlichkeiten aus Lohn- und Kirchensteuer",
    "1742": "Verbindlichkeiten im Rahmen der sozialen Sicherheit",
  },
  SKR04: {
    "6020": "Gehälter",
    "6024": "Geschäftsführergehälter der GmbH-Gesellschafter",
    "6110": "Gesetzliche soziale Aufwendungen",
    "6171": "Soziale Abgaben für Minijobber",
    "6036": "Pauschale Steuer für Minijobber",
    "6035": "Löhne für Minijobs",
    "3720": "Verbindlichkeiten aus Lohn und Gehalt",
    "3730": "Verbindlichkeiten aus Lohn- und Kirchensteuer",
    "3740": "Verbindlichkeiten im Rahmen der sozialen Sicherheit",
  },
};

/** Was die Buchung von einer Abrechnung braucht (Spalten von `payslips`) */
export interface LohnBuchungsAbrechnung {
  art: Beschaeftigungsart;
  brutto: Cents;
  lohnsteuer: Cents;
  soli: Cents;
  kirchensteuer: Cents;
  /** Anteile des Beschäftigten zur Sozialversicherung */
  svArbeitnehmer: Cents;
  /** Aufwand des Arbeitgebers über den Lohn hinaus: Anteile, Umlagen und Pauschsteuer */
  svArbeitgeber: Cents;
  /** Pauschsteuer im Minijob, in `svArbeitgeber` enthalten */
  pauschsteuer: Cents;
  netto: Cents;
  auszahlung: Cents;
}

/*
 * Sachbezug Dienstwagen und steuerfreier Fahrtkostenzuschuss (#3052), Konten aus dem DATEV-Kontenrahmen 2026 (SKR03
 * Art.-Nr. 11174 S. 22 und 27, SKR04 Art.-Nr. 11175 S. 18, 21 und 22): SKR03 4152 / SKR04 6072 „Sachzuwendungen und
 * Dienstleistungen an Arbeitnehmer“, 4153 / 6073 dasselbe „an Gesellschafter-Geschäftsführer“, 4175 / 6090
 * „Fahrtkostenerstattung Wohnung/Arbeitsstätte“, 8611 / 4947 „Verrechnete sonstige Sachbezüge aus Fahrzeug-Gestellung
 * 19 % USt“ (Automatikkonto, sonstige betriebliche Erträge) und 8614 / 4949 „Verrechnete sonstige Sachbezüge ohne
 * Umsatzsteuer“. Kein Nebenbuch: Anders als LOHN_KONTEN bleiben die Konten für freie Buchungen offen, etwa für einen
 * Gutschein an Beschäftigte auf 4152.
 *
 * Die Überlassung des Fahrzeugs an Beschäftigte ist eine Leistung gegen Arbeitsleistung. Bemessen nach den lohnsteuerlichen
 * Werten (1 % des Listenpreises, 0,03 % je Entfernungskilometer) gelten diese als Bruttowerte, aus denen die Umsatzsteuer
 * herauszurechnen ist, ohne den Abschlag von 20 % für Kosten ohne Vorsteuer, den es nur für die Privatnutzung durch den
 * Unternehmer gibt (UStAE 15.23 Abs. 11 Satz 2 Nr. 1; so rechnet auch das Umsatzsteuer-Handbuch 2022 des BMF:
 * 6.480 € → 1.034,62 € Steuer). Nicht abgebildet: Für Elektro- und Hybridfahrzeuge gilt in der Umsatzsteuer der volle
 * Listenpreis (UStAE 15.23 Abs. 11 Satz 2 Nr. 1 Satz 1: keine Kürzung des Listenpreises; BMF-Schreiben vom 7. Februar 2022,
 * BStBl I S. 197), der Sachbezug der Abrechnung ist dann zu niedrig.
 */
export const LOHN_SACHBEZUG_KONTEN = {
  SKR03: { sachzuwendungen: "4152", sachzuwendungenGgf: "4153", fahrtkosten: "4175", kfz: "8611", kfzOhneUst: "8614" },
  SKR04: { sachzuwendungen: "6072", sachzuwendungenGgf: "6073", fahrtkosten: "6090", kfz: "4947", kfzOhneUst: "4949" },
} as const satisfies Record<Kontenrahmen, Record<string, string>>;

export const LOHN_SACHBEZUG_KONTO_NAMEN: Record<Kontenrahmen, Record<string, string>> = {
  SKR03: {
    "4152": "Sachzuwendungen und Dienstleistungen an Arbeitnehmer",
    "4153": "Sachzuwendungen und Dienstleistungen an Gesellschafter-Geschäftsführer",
    "4175": "Fahrtkostenerstattung - Wohnung/Arbeitsstätte",
    "8611": "Verrechnete sonstige Sachbezüge aus Fahrzeug-Gestellung 19 % USt",
    "8614": "Verrechnete sonstige Sachbezüge ohne Umsatzsteuer",
  },
  SKR04: {
    "6072": "Sachzuwendungen und Dienstleistungen an Arbeitnehmer",
    "6073": "Sachzuwendungen und Dienstleistungen an Gesellschafter-Geschäftsführer",
    "6090": "Fahrtkostenerstattung Wohnung/Arbeitsstätte",
    "4947": "Verrechnete sonstige Sachbezüge aus Fahrzeug-Gestellung 19 % USt",
    "4949": "Verrechnete sonstige Sachbezüge ohne Umsatzsteuer",
  },
};

/** Sachbezug Dienstwagen und steuerfreier Fahrtkostenzuschuss einer Abrechnung, beide im Brutto enthalten (#3052) */
export interface LohnSachbezug {
  /** Überlassung eines Fahrzeugs für Privatfahrten und Wege zur ersten Tätigkeitsstätte; nach dem Netto abgezogen */
  sachbezugKfz: Cents;
  /** Steuerfreier Zuschuss zu den Fahrten zur Arbeit, etwa ein Jobticket (§ 3 Nr. 15 EStG); mit dem Lohn ausgezahlt */
  fahrtkostenzuschuss: Cents;
  /** Kleinunternehmer im abgerechneten Monat: Sachbezug ohne Umsatzsteuer (§ 19 Abs. 1 UStG) */
  kleinunternehmer: boolean;
}

const OHNE_SACHBEZUG: LohnSachbezug = { sachbezugKfz: 0, fahrtkostenzuschuss: 0, kleinunternehmer: false };

export type LohnBuchungErgebnis = { ok: true; lines: PostingLine[] } | { ok: false; meldung: string };

const soll = (account: string, amount: Cents): PostingLine => ({ account, debit: amount, credit: 0, taxCode: null });
const haben = (account: string, amount: Cents): PostingLine => ({ account, debit: 0, credit: amount, taxCode: null });
const betrag = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Was sich an der Abrechnung nicht buchen lässt; null = buchbar */
function nichtBuchbar(a: LohnBuchungsAbrechnung, rechtsform: Rechtsform, sb: LohnSachbezug): string | null {
  const werte = [a.brutto, a.lohnsteuer, a.soli, a.kirchensteuer, a.svArbeitnehmer, a.svArbeitgeber, a.pauschsteuer, a.netto, a.auszahlung];
  if (![...werte, sb.sachbezugKfz, sb.fahrtkostenzuschuss].every(betrag)) return "Die Abrechnung enthält ungültige Beträge.";
  if (sb.sachbezugKfz + sb.fahrtkostenzuschuss > a.brutto)
    return "Sachbezug Dienstwagen und Fahrtkostenzuschuss sind Teil des Bruttos und können zusammen nicht höher sein.";
  if (a.brutto - a.lohnsteuer - a.soli - a.kirchensteuer - a.svArbeitnehmer !== a.netto)
    return "Brutto, Abzüge und Netto der Abrechnung passen nicht zusammen.";
  if (a.pauschsteuer > a.svArbeitgeber || (a.pauschsteuer > 0 && a.art !== "minijob")) return "Eine Pauschsteuer gibt es nur im Minijob.";
  if (a.art === "ggf" && !isKapitalgesellschaft(rechtsform)) {
    return "Einen Gesellschafter-Geschäftsführer gibt es nur in GmbH und UG; im Einzelunternehmen ist der Lohn des Inhabers eine Entnahme.";
  }
  // Ein Zuschuss zur privaten Kranken- und Pflegeversicherung gehört auf ein eigenes Konto; rechnen kann Haben ihn noch nicht
  if (sb.sachbezugKfz === 0 && a.auszahlung > a.netto)
    return "Eine Auszahlung über das Netto hinaus (Zuschuss zur Krankenversicherung) ist in der Buchung nicht unterstützt.";
  if (a.auszahlung !== a.netto - sb.sachbezugKfz) return "Die Auszahlung muss das Netto abzüglich des Sachbezugs Dienstwagen sein.";
  return null;
}

/**
 * Erlös aus dem Sachbezug Dienstwagen: herausgerechnete Umsatzsteuer, kaufmännisch gerundet wie die freie Buchung
 * (freieBuchungPosting); Netto und Steuer tragen den Steuerschlüssel, damit die Voranmeldung sie in Kz 81 zählt. Als
 * Kleinunternehmer der ganze Wert ohne Steuer.
 */
function sachbezugErloes(sb: LohnSachbezug, kontenrahmen: Kontenrahmen): PostingLine[] {
  const k = LOHN_SACHBEZUG_KONTEN[kontenrahmen];
  if (sb.kleinunternehmer) return [haben(k.kfzOhneUst, sb.sachbezugKfz)];
  const steuer = roundHalfAwayFromZero((sb.sachbezugKfz * 1900) / 11_900);
  return [
    { ...haben(k.kfz, sb.sachbezugKfz - steuer), taxCode: "USt19" },
    { ...haben(ACCOUNTS[kontenrahmen].ust[1900], steuer), taxCode: "USt19" },
  ];
}

/**
 * Buchungssatz einer Abrechnung: Aufwand an Verbindlichkeiten, ohne Steuerschlüssel (Lohn ist keine Leistung im Sinne des
 * UStG). Zeilen mit 0 € entfallen. Mit Sachbezug Dienstwagen bzw. Fahrtkostenzuschuss (#3052) gehen diese Teile des Bruttos
 * auf eigene Konten; der Sachbezug ist zugleich ein Erlös mit Umsatzsteuer und mindert die Auszahlung.
 */
export function lohnBuchung(
  a: LohnBuchungsAbrechnung,
  kontenrahmen: Kontenrahmen,
  rechtsform: Rechtsform,
  sb: LohnSachbezug = OHNE_SACHBEZUG,
): LohnBuchungErgebnis {
  const fehler = nichtBuchbar(a, rechtsform, sb);
  if (fehler) return { ok: false, meldung: fehler };
  const k = LOHN_KONTEN[kontenrahmen];
  const s = LOHN_SACHBEZUG_KONTEN[kontenrahmen];
  const minijob = a.art === "minijob";
  const aufwand = a.art === "ggf" ? k.ggf : minijob ? k.minijob : k.gehaelter;
  const lines = [
    soll(aufwand, a.brutto - sb.sachbezugKfz - sb.fahrtkostenzuschuss),
    soll(a.art === "ggf" ? s.sachzuwendungenGgf : s.sachzuwendungen, sb.sachbezugKfz),
    soll(s.fahrtkosten, sb.fahrtkostenzuschuss),
    soll(minijob ? k.minijobSozial : k.sozial, a.svArbeitgeber - a.pauschsteuer),
    soll(k.minijobPauschsteuer, a.pauschsteuer),
    haben(k.verbLohn, a.auszahlung),
    haben(k.verbLohnsteuer, a.lohnsteuer + a.soli + a.kirchensteuer),
    haben(k.verbSv, a.svArbeitnehmer + a.svArbeitgeber),
    ...(sb.sachbezugKfz > 0 ? sachbezugErloes(sb, kontenrahmen) : []),
  ];
  return { ok: true, lines: lines.filter((l) => l.debit !== 0 || l.credit !== 0) };
}

/** Gegenbuchung beim Storno einer Abrechnung: dieselben Zeilen, Soll und Haben getauscht, mit Steuerschlüssel (#3052) */
export function lohnStornoBuchung(lines: readonly PostingLine[]): PostingLine[] {
  return lines.map((l) => ({ account: l.account, debit: l.credit, credit: l.debit, taxCode: l.taxCode, ...(l.basis != null ? { basis: -l.basis } : {}) }));
}
