import { ACCOUNTS, type Cents } from "@haben/core";
import { datevSachkonto, isPersonenkonto, type Kontenrahmen } from "./datev.ts";
import { datevZeilen, type DatevSteuerBooking, type DatevZeile } from "./datev-steuer.ts";

/*
 * Salden je Sachkonto aus einem DATEV-Buchungsstapel, so wie Haben sie selbst gebucht hätte: damit lassen sich Bilanz, GuV
 * und die Steuern einer GmbH aus dem Altbestand mit denselben Funktionen rechnen wie aus dem eigenen Journal.
 */

export type DatevSaldenBooking = DatevSteuerBooking;

export interface DatevSaldo {
  account: string;
  /** Soll − Haben */
  saldo: Cents;
}

/**
 * Sonstige Vermögensgegenstände und sonstige Verbindlichkeiten für Personenkonten mit Gegensaldo. Quelle: DATEV-Kontenrahmen
 * SKR 03 und SKR 04, gültig für 2026 (Art.-Nr. 11174 und 11175), Klasse 9 „Personenkonten“: Debitoren mit Sollsaldo
 * Forderungen aus Lieferungen und Leistungen, mit Habensaldo sonstige Verbindlichkeiten; Kreditoren mit Habensaldo
 * Verbindlichkeiten aus Lieferungen und Leistungen, mit Sollsaldo sonstige Vermögensgegenstände. Verrechnen ist nicht
 * erlaubt (§ 246 Abs. 2 Satz 1 HGB).
 */
const SONSTIGE: Record<Kontenrahmen, { vermoegen: string; verbindlichkeiten: string }> = {
  SKR03: { vermoegen: "1500", verbindlichkeiten: "1700" },
  SKR04: { vermoegen: "1300", verbindlichkeiten: "3500" },
};

/**
 * Sammelkonto eines Personenkontos nach seinem Saldo. Debitor oder Kreditor nach der ersten Ziffer (Kontenrahmen 2026,
 * Klasse 9: 10000–69999 Debitoren, 70000–99999 Kreditoren bei vierstelligen Sachkonten). DATEV-Format, Buchungsstapel
 * (developer.datev.de, Feld Konto): „Die Personenkontenlänge darf nur 1 Stelle länger sein als die definierte
 * Sachkontennummernlänge“, Sachkontenlänge 4 bis 8 in der Kopfzeile; die erste Ziffer bestimmt die Art also bei jeder Länge.
 */
function sammelkonto(kontenrahmen: Kontenrahmen, person: NonNullable<DatevZeile["person"]>, saldo: Cents): string {
  const a = ACCOUNTS[kontenrahmen];
  if (person === "debitor") return saldo > 0 ? a.forderungen : SONSTIGE[kontenrahmen].verbindlichkeiten;
  return saldo < 0 ? a.verbindlichkeiten : SONSTIGE[kontenrahmen].vermoegen;
}

function summen(bookings: readonly DatevSaldenBooking[], kontenrahmen: Kontenrahmen) {
  const sachkonten = new Map<string, Cents>();
  const personen = new Map<string, { saldo: Cents; person: NonNullable<DatevZeile["person"]> }>();
  for (const b of bookings) {
    for (const { account, saldo, person } of datevZeilen(b, kontenrahmen).zeilen) {
      if (person) personen.set(account, { saldo: (personen.get(account)?.saldo ?? 0) + saldo, person });
      else sachkonten.set(account, (sachkonten.get(account) ?? 0) + saldo);
    }
  }
  return { sachkonten, personen };
}

const sortiert = (salden: Map<string, Cents>): DatevSaldo[] =>
  [...salden]
    .filter(([, saldo]) => saldo !== 0)
    .map(([account, saldo]) => ({ account, saldo }))
    .sort((a, b) => a.account.localeCompare(b.account, "de", { numeric: true }));

/** Salden je Sachkonto ohne die Personenkonten; für den Vortrag aus den Vorjahren, deren Personenkonten datevSalden saldiert */
export function datevSachkontenSalden(bookings: readonly DatevSaldenBooking[], kontenrahmen: Kontenrahmen): DatevSaldo[] {
  return sortiert(summen(bookings, kontenrahmen).sachkonten);
}

/**
 * Salden je Sachkonto (Soll − Haben), die Steuer wie DATEV (datev-steuer.ts). Personenkonten saldiert Haben je Konto und
 * nimmt sie dann nach ihrem Saldo auf die Sammelkonten (sammelkonto). Weil ein offener Posten aus dem Vorjahr im Jahr
 * ausgleicht, gehen die Buchungen der Vorjahre (`vorjahre`) in die Personenkonten mit ein: Die Sammelkonten stehen dann mit
 * dem Saldo zum Jahresende da, die Sachkonten nur mit dem des Jahres (Vortrag mit datevSachkontenSalden).
 */
export function datevSalden(bookings: readonly DatevSaldenBooking[], kontenrahmen: Kontenrahmen, vorjahre: readonly DatevSaldenBooking[] = []): DatevSaldo[] {
  const { sachkonten } = summen(bookings, kontenrahmen);
  const { personen } = summen([...vorjahre, ...bookings], kontenrahmen);
  for (const { saldo, person } of personen.values()) {
    if (saldo === 0) continue;
    const konto = sammelkonto(kontenrahmen, person, saldo);
    sachkonten.set(konto, (sachkonten.get(konto) ?? 0) + saldo);
  }
  return sortiert(sachkonten);
}

/**
 * Saldenvortragskonten 9000 bis 9009 (DATEV-Kontenrahmen SKR 03 und SKR 04 2026: 9000 und 9001–9007 „Saldenvorträge,
 * Sachkonten“, 9008 „Saldenvorträge, Debitoren“, 9009 „Saldenvorträge, Kreditoren“): Stehen sie im Stapel eines Jahres,
 * bringt er seine Eröffnungsbilanz selbst mit. Das Summenvortragskonto 9090 zählt nicht dazu.
 */
export function hasOpeningBalances(bookings: readonly DatevSaldenBooking[]): boolean {
  // Bei Sachkontenlänge 5 heißen sie 90000 bis 90090; gekürzt wie in datevSalden
  const isVortrag = (account: string, accountLength: number) =>
    !isPersonenkonto(account, accountLength) && /^900\d$/.test(datevSachkonto(account, accountLength));
  return bookings.some((b) => isVortrag(b.account, b.accountLength || 4) || isVortrag(b.contraAccount, b.accountLength || 4));
}
