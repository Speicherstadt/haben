import {
  filingPeriodOfMonth,
  frequencyAt,
  latestEndedPeriod,
  lastMonthOfPeriod,
  monthsFrom,
  monthsOfPeriod,
  offeneZahllast,
  parsePeriodKey,
  periodRange,
  previousPeriod,
  type Cents,
  type VatPeriod,
} from "@haben/core";
import { loadCompany } from "../stammdaten/index.ts";
import { computedValues, returnsForPeriod } from "./vat.ts";
import { ustvaPosten } from "./zahlung.ts";
import { ersterBuchungsmonat, loadFrequencies, offeneZeitraeume, periodProblem, voranmeldungenAb } from "./zeitraum.ts";

/*
 * Offene Umsatzsteuer: Übersicht und Steuer-Rücklage (#1629) laden dieselben Zahlen und rechnen mit `offeneZahllast` aus
 * @haben/core, damit beide denselben Betrag zeigen.
 */

/** Der zuletzt abgelaufene Voranmeldungszeitraum mit seiner Anmeldung, den Buchungen und den offenen Posten; `heute` als JJJJ-MM-TT */
export async function ladeZahllast(heute: string) {
  const settings = await loadFrequencies();
  const monat = parsePeriodKey(heute.slice(0, 7))!;
  // Befreit (keine Voranmeldung) bleibt es beim Vormonat, ohne Aufgabe
  const ended = latestEndedPeriod(settings, monat);
  const period: VatPeriod = ended ?? previousPeriod(monat);
  const [returns, company, computed, { posten, ohneBezug }, buchungsmonat] = await Promise.all([
    returnsForPeriod(period),
    loadCompany(),
    computedValues(period),
    ustvaPosten(),
    ersterBuchungsmonat(heute),
  ]);
  const { end } = periodRange(period);
  const laufend = filingPeriodOfMonth(monat, frequencyAt(settings, monat));
  const entwurf = returns.find((r) => r.status === "draft");
  const berichtigt = entwurf && returns.find((r) => r.id === entwurf.correctsId);
  const offeneErstattung = posten.filter((p) => p.year === period.year && p.month === period.month).reduce((s, p) => s + Math.min(0, p.offen), 0);
  return {
    period,
    current: entwurf ?? returns[0] ?? null,
    /** Zahllast aus den Buchungen, solange keine Anmeldung gespeichert ist */
    computedKz83: computed.kz83,
    /**
     * Zahllast der zuletzt abgegebenen Voranmeldung, solange ein Entwurf sie berichtigt; sonst 0. Eine Erstattung nur, soweit
     * sie eingegangen ist: Den Rest verrechnet die Berichtigung im selben Zeitraum
     */
    angemeldet: berichtigt ? berichtigt.kz83 - offeneErstattung : 0,
    /** Offene Zahllast und Erstattungen abgegebener Voranmeldungen (offene Posten) */
    posten: posten.filter((p) => p.offen !== 0),
    /**
     * Nach Ende des Zeitraums schon an das Finanzamt gezahlt, ohne Bezug auf eine Voranmeldung und ohne passenden
     * Posten: zählt für den noch nicht abgegebenen Zeitraum
     */
    vatPaid: ohneBezug.filter((z) => z.bookingDate >= end).reduce((s, z) => s - z.amount, 0),
    /** Wie bei den Fristen: Was vor der ersten Voranmeldung aus Haben endete, ist in der Übersicht nicht fällig */
    voranmeldungenAb: voranmeldungenAb(company, buchungsmonat),
    /** Von der Voranmeldung befreit: keine Aufgabe zur Voranmeldung */
    exempt: ended === null || periodProblem(settings, period) !== null,
    kleinunternehmer: company.kleinunternehmer,
    /** Erster Monat des laufenden Voranmeldungszeitraums; null, wenn befreit */
    laufendAb: laufend && monthsOfPeriod(laufend)[0]!,
    /** Letzter befreiter Monat des Jahres vor `laufendAb`, wenn die Befreiung unterjährig endete */
    befreitBis:
      (laufend && monthsFrom({ year: monat.year, month: 1 }, monthsOfPeriod(laufend)[0]!.month - 1).findLast((m) => frequencyAt(settings, m) === "keine")) ??
      null,
    /** Im laufenden Monat von der Voranmeldung befreit (§ 18 Abs. 2 Satz 3 UStG), nicht als Kleinunternehmer ohne Umsatzsteuer */
    befreit: !company.kleinunternehmer && frequencyAt(settings, monat) === "keine",
  };
}

export interface OffeneUmsatzsteuer {
  betrag: Cents;
  /** Letzter Monat des zuletzt abgelaufenen Zeitraums, der im Betrag steckt; null, wenn befreit oder vor der ersten Voranmeldung aus Haben */
  bis: VatPeriod | null;
  /** Frühere abgelaufene Zeiträume ohne Abgabe: Ihre Umsatzsteuer fehlt im Betrag, etwa bei Dauerfristverlängerung */
  fehlen: VatPeriod[];
  /** Erster Monat des laufenden Zeitraums, noch nicht im Betrag; null ohne Voranmeldung und für Kleinunternehmer */
  laufendAb: VatPeriod | null;
  /** Bis zu diesem Monat war das laufende Jahr befreit, danach nicht mehr; sonst null */
  befreitBis: VatPeriod | null;
  /** Von der Voranmeldung befreit: Die Umsatzsteuer kommt erst mit der Jahreserklärung (§ 18 Abs. 4 UStG) */
  befreit: boolean;
}

/** Die offene Umsatzsteuer der Übersicht als ein Betrag, für die Steuer-Rücklage */
export async function offeneUmsatzsteuer(heute: string): Promise<OffeneUmsatzsteuer> {
  const [stand, offene] = await Promise.all([ladeZahllast(heute), offeneZeitraeume(heute)]);
  const { offen, vorStart } = offeneZahllast({
    posten: stand.posten,
    zeitraum: stand.period,
    status: stand.current?.status ?? null,
    voranmeldungenAb: stand.voranmeldungenAb,
    // Befreit zeigt die Übersicht ersatzweise den Vormonat; als Rücklage wäre ein Monat aus dem Jahr herausgegriffen
    berechnet: stand.exempt ? 0 : stand.computedKz83,
    angemeldet: stand.angemeldet,
    gezahlt: stand.vatPaid,
  });
  const imBetrag = (p: VatPeriod) => p.year === stand.period.year && p.month === stand.period.month;
  return {
    betrag: offen,
    bis: stand.exempt || vorStart || (stand.befreit && offen === 0) ? null : lastMonthOfPeriod(stand.period),
    fehlen: offene.filter((p) => !imBetrag(p)),
    laufendAb: stand.kleinunternehmer ? null : stand.laufendAb,
    befreitBis: stand.kleinunternehmer ? null : stand.befreitBis,
    befreit: stand.befreit,
  };
}
