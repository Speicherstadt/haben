import type { LiquiditaetsPosten } from "./liquiditaet.ts";
import { lueckenHinweise, sammelPosten, zahltagRechner, type LohnAnteil, type LohnTeil, type LohnVorschauEingabe } from "./liquiditaet-lohn.ts";
import { monatsname } from "./lohnabrechnung/index.ts";
import { lstaFrist, lstaKey, lstaLabel, lstaZeitraumAm, type LstaTurnus } from "./lohnsteuer-anmeldung.ts";
import type { Cents } from "./money.ts";
import { beitragstermine } from "./sv-meldeportal/termine.ts";
import { monatsschluessel } from "./sv-meldeportal/typen.ts";

/*
 * Lohnsteuer und Beiträge zur Sozialversicherung in der Liquiditätsvorschau (#1381), aus denselben Anteilen wie die
 * Auszahlung (liquiditaet-lohn.ts), mit eigenen Terminen und eigenem Verbindlichkeitskonto:
 *
 * - Lohnsteuer mit Soli und Kirchensteuer je Anmeldungszeitraum, zugeordnet nach dem Zahltag im Turnus des Zahltag-Jahres
 *   wie die Lohnsteuer-Anmeldung in Haben (lohnsteuer-anmeldung.ts), fällig am zehnten Tag nach dem Zeitraum (`lstaFrist`,
 *   § 41a Abs. 1 Satz 1 EStG). Die Pauschsteuer im Minijob geht mit den Beiträgen an die Minijob-Zentrale (§ 40a Abs. 6 EStG).
 * - Beiträge je Monat der Beschäftigung und Einzugsstelle, fällig am drittletzten Bankarbeitstag dieses Monats
 *   (`beitragstermine`, § 23 Abs. 1 Satz 2 SGB IV), unabhängig vom Zahltag. Ohne Einzugsstelle (Gesellschafter-
 *   Geschäftsführer ohne SV-Pflicht) keine.
 *
 * Bezahlt ist, was der Saldo des Kontos sagt (SKR03 1741/1742, SKR04 3730/3740), wie bei der Auszahlung.
 */

export interface LohnAbgabenEingabe extends LohnVorschauEingabe {
  /** Saldo der Verbindlichkeiten aus Lohn- und Kirchensteuer (Haben − Soll); negativ = überzahlt */
  saldoLohnsteuer: Cents;
  /** Saldo der Verbindlichkeiten im Rahmen der sozialen Sicherheit (Haben − Soll); negativ = überzahlt */
  saldoSozialversicherung: Cents;
  /** Anmeldungszeitraum der Lohnsteuer je Kalenderjahr des Zahltags; ohne Eintrag monatlich */
  lstTurnus: Readonly<Record<number, LstaTurnus>>;
}

/** Anmeldungszeitraum der Lohnsteuer zu einem Zahltag und seine Frist */
function lstZeitraum(e: LohnAbgabenEingabe, zahltag: string) {
  const zeitraum = lstaZeitraumAm(zahltag, e.lstTurnus[Number(zahltag.slice(0, 4))] ?? "monatlich");
  return { zeitraum, frist: lstaFrist(zeitraum, e.bundesland) };
}

function lohnsteuerTeile(e: LohnAbgabenEingabe, zahltagIm: ReturnType<typeof zahltagRechner>): LohnTeil[] {
  return e.anteile.flatMap((a) => {
    const zahltag = a.zahltag ?? zahltagIm(a.jahr, a.monat);
    if (zahltag === null) return [];
    const { zeitraum, frist } = lstZeitraum(e, zahltag);
    const id = lstaKey(zeitraum);
    return [{ anteil: a, betrag: a.lohnsteuer, termin: frist, gruppe: id, text: `Lohnsteuer ${lstaLabel(zeitraum)}`, quelle: { art: "lohnsteuer", id } }];
  });
}

function svTeile(e: LohnAbgabenEingabe): LohnTeil[] {
  return e.anteile.flatMap((a: LohnAnteil) => {
    const stelle = a.einzugsstelle;
    if (!stelle) return [];
    const id = monatsschluessel(a.jahr, a.monat);
    return [
      {
        anteil: a,
        betrag: a.sozialversicherung,
        termin: beitragstermine(a.jahr, a.monat).faelligkeit,
        // Wie der Beitragsnachweis je Betriebsnummer; fehlt sie, trennt der Name
        gruppe: `${id}|${stelle.betriebsnummer || stelle.name}`,
        text: `Sozialversicherung ${monatsname(a.jahr, a.monat)} an ${stelle.name || "die Krankenkasse"}`,
        quelle: { art: "sozialversicherung", id },
      },
    ];
  });
}

/**
 * Lohnsteuer je Anmeldungszeitraum und Beiträge je Monat und Einzugsstelle bis zum Ende des Horizonts, mit dem offenen
 * Teil der gebuchten Abrechnungen; was die Konten darüber hinaus offen haben, steht als „aus früheren Zeiträumen“ heute.
 * Lücken nennt `hinweise` mit denselben Sätzen wie die Auszahlung, wenn ein Termin der Abgaben des Monats im Horizont liegt.
 */
export function lohnAbgabenPosten(e: LohnAbgabenEingabe): { posten: LiquiditaetsPosten[]; hinweise: string[] } {
  const zahltagIm = zahltagRechner(e);
  const lohnsteuer = sammelPosten(e, e.saldoLohnsteuer, lohnsteuerTeile(e, zahltagIm), {
    text: "Lohnsteuer aus früheren Zeiträumen",
    quelle: { art: "lohnsteuer", id: "" },
  });
  const sozialversicherung = sammelPosten(e, e.saldoSozialversicherung, svTeile(e), {
    text: "Beiträge aus früheren Zeiträumen",
    quelle: { art: "sozialversicherung", id: "" },
  });
  const hinweise = lueckenHinweise(e, (l) => {
    const zahltag = zahltagIm(l.jahr, l.monat);
    const lohnsteuer = zahltag !== null && l.einzugsstelle?.art !== "minijob-zentrale";
    return [lohnsteuer ? lstZeitraum(e, zahltag).frist : null, l.einzugsstelle === null ? null : beitragstermine(l.jahr, l.monat).faelligkeit];
  });
  return { posten: [...lohnsteuer, ...sozialversicherung], hinweise };
}
