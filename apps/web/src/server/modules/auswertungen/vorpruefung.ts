import {
  addDays,
  dueDate,
  filingPeriodOfMonth,
  formatEuro,
  frequencyAt,
  kontenNurBis,
  lastMonthOfPeriod,
  periodKey,
  periodLabel,
  periodRange,
  unvollstaendigText,
  zeitraumZaehlt,
  type VatPeriod,
  type Zeitraum,
} from "@haben/core";
import { today } from "../../today.ts";
import { transitBalance } from "../buchhaltung/index.ts";
import { kleinunternehmerForMonth, loadCompany } from "../stammdaten/index.ts";
import {
  abgegebeneZeitraeume,
  computeVatFigures,
  dauerfristFor,
  ersterVoranmeldungszeitraum,
  loadFrequencies,
  preflight,
  type PreflightIssue,
  type VatFigures,
} from "../umsatzsteuer/index.ts";
import { faelligeVorlagen, kontoAbdeckung } from "../vollstaendigkeit/index.ts";
import { abgleichIssues, vatAbgleich, type Abgleich } from "./abgleich.ts";

/*
 * Vorprüfung: was in einem Zeitraum noch fehlt. Eine Abfrage für die Voranmeldung, das KI-Werkzeug und die Ansicht je Monat
 * unter Auswertungen (#4061), die auch ohne Voranmeldung geht. Nur lesend, gespeichert wird nichts.
 */

const tage = (period: VatPeriod): Zeitraum => {
  const { start, end } = periodRange(period);
  return { von: start, bis: addDays(end, -1) };
};

/** Konten, deren Umsätze vor dem Ende des Zeitraums aufhören, und Vorlagen, deren Termin der Lauf nicht anlegen konnte */
async function abrufeUndVorlagen(zeitraum: Zeitraum, heute: string): Promise<PreflightIssue[]> {
  const issues: PreflightIssue[] = [];
  const konten = kontenNurBis(await kontoAbdeckung(), zeitraum, heute);
  if (konten.length > 0) {
    issues.push({
      tone: "warn",
      text: unvollstaendigText({ art: "konto", ton: "warn", anzahl: konten.length, konten, link: "/bank" }, zeitraum),
      link: "/bank",
      ...(konten.length === 1 ? { konto: konten[0]!.id } : {}),
    });
  }
  const { rechnungen, belege } = await faelligeVorlagen(zeitraum.bis < heute ? zeitraum.bis : heute);
  if (rechnungen > 0) {
    issues.push({
      tone: "warn",
      text: `${rechnungen} ${rechnungen === 1 ? "wiederkehrende Rechnung ist" : "wiederkehrende Rechnungen sind"} fällig und noch nicht angelegt.`,
      link: "/rechnungen/wiederkehrend",
    });
  }
  if (belege > 0) {
    issues.push({
      tone: "warn",
      text: `${belege} ${belege === 1 ? "Dauerbeleg ist" : "Dauerbelege sind"} fällig und noch nicht angelegt.`,
      link: "/dauerbelege",
    });
  }
  return issues;
}

/** Alle Hinweise der Vorprüfung; `abgleich`, wenn der Aufrufer ihn schon hat */
export async function vorpruefung(period: VatPeriod, figures: VatFigures, abgleich?: Abgleich, heute = today()): Promise<PreflightIssue[]> {
  return [...(await abrufeUndVorlagen(tage(period), heute)), ...(await preflight(period, figures)), ...abgleichIssues(abgleich ?? (await vatAbgleich(period)))];
}

export interface MonatsVorpruefung {
  monat: VatPeriod;
  zeitraum: Zeitraum;
  /** Der Monat ist noch nicht vorbei, es kann noch etwas dazukommen */
  laeuft: boolean;
  hinweise: PreflightIssue[];
  /** Die Voranmeldung, zu der der Monat gehört; null, wenn keine abzugeben ist */
  voranmeldung: { key: string; bezeichnung: string; faellig: string; stand: "abgegeben" | "offen" | "laeuft" } | null;
}

async function voranmeldungDesMonats(monat: VatPeriod, heute: string): Promise<MonatsVorpruefung["voranmeldung"]> {
  const settings = await loadFrequencies();
  const zeitraum = filingPeriodOfMonth(monat, frequencyAt(settings, monat));
  if (!zeitraum) return null;
  const ende = lastMonthOfPeriod(zeitraum);
  if (!zeitraumZaehlt(settings, await ersterVoranmeldungszeitraum(heute), zeitraum, await kleinunternehmerForMonth(ende.year, ende.month))) return null;
  const key = periodKey(zeitraum);
  const abgegeben = (await abgegebeneZeitraeume()).some((z) => periodKey(z) === key);
  const { bundesland } = await loadCompany();
  return {
    key,
    bezeichnung: periodLabel(zeitraum),
    faellig: dueDate(zeitraum, bundesland, await dauerfristFor(zeitraum.year)),
    stand: abgegeben ? "abgegeben" : tage(zeitraum).bis < heute ? "offen" : "laeuft",
  };
}

/** Die Vorprüfung eines Monats, auch für Quartalszahler, Befreite und Kleinunternehmer (#4061) */
export async function monatsVorpruefung(monat: VatPeriod, heute = today()): Promise<MonatsVorpruefung> {
  const zeitraum = tage(monat);
  const hinweise = await vorpruefung(monat, await computeVatFigures(monat), undefined, heute);
  const transit = await transitBalance(zeitraum.bis);
  if (transit !== 0) {
    hinweise.push({
      tone: "info",
      text: `Geldtransit am Monatsende nicht ausgeglichen: Zu ${formatEuro(Math.abs(transit))} zwischen deinen eigenen Konten fehlt die Gegenbuchung.`,
      link: "/konten",
    });
  }
  return { monat, zeitraum, laeuft: zeitraum.bis >= heute, hinweise, voranmeldung: await voranmeldungDesMonats(monat, heute) };
}
