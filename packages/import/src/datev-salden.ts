import { type Cents, sammelkontoFuerSaldo } from "@haben/core";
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
 * nimmt sie dann nach ihrem Saldo auf die Sammelkonten (sammelkontoFuerSaldo). Weil ein offener Posten aus dem Vorjahr im Jahr
 * ausgleicht, gehen die Buchungen der Vorjahre (`vorjahre`) in die Personenkonten mit ein: Die Sammelkonten stehen dann mit
 * dem Saldo zum Jahresende da, die Sachkonten nur mit dem des Jahres (Vortrag mit datevSachkontenSalden).
 */
export function datevSalden(bookings: readonly DatevSaldenBooking[], kontenrahmen: Kontenrahmen, vorjahre: readonly DatevSaldenBooking[] = []): DatevSaldo[] {
  const { sachkonten } = summen(bookings, kontenrahmen);
  const { personen } = summen([...vorjahre, ...bookings], kontenrahmen);
  for (const { saldo, person } of personen.values()) {
    if (saldo === 0) continue;
    const konto = sammelkontoFuerSaldo(kontenrahmen, person, saldo);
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
