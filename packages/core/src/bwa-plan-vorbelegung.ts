import { planJahreswert, planMonate, verteilePlan, type PlanKostenart } from "./bwa-plan.ts";
import type { PlanZeile } from "./bwa-plan-zeilen.ts";
import type { Zeitraum } from "./bwa-zeitraum.ts";
import type { BasisPoints, Cents } from "./money.ts";

/*
 * Vorbelegung eines Plans aus dem Ist (#1611): je Kostenart eine Zeile aus dem Vorjahr oder den letzten zwölf Monaten.
 * Einmaliges steht nach festen Regeln als eigene Zeile daneben, mit dem Grund, und zählt nicht, bis man es übernimmt.
 */

/** Ein Istbetrag der Basis; Erträge und Kosten positiv wie in den Zeilen der BWA, eine Erstattung negativ */
export interface PlanIst {
  kostenart: PlanKostenart;
  datum: string;
  betrag: Cents;
  /** Geschäftspartner, sonst der Beleg; null, wenn die Buchung keinen nennt, etwa Lohn oder Bankgebühren */
  partner: PlanPartner | null;
  /** Buchwert einer verkauften oder ausgebuchten Anlage */
  restbuchwert?: PlanPartner;
}

export interface PlanPartner {
  /** Fasst Buchungen desselben Partners zusammen, auch ohne Kontakt */
  schluessel: string;
  /** Kontakt, Beleg oder Anlage */
  id: string;
  name: string;
}

export interface PlanVorgaben {
  /** Zeitraum der Istbeträge aus vollen Monaten, höchstens zwölf */
  basis: Zeitraum;
  /** Wirtschaftsjahr, das geplant wird */
  jahr: Zeitraum;
  verteilung: "saisonal" | "gleichmaessig";
  regler: BasisPoints;
  reglerJeKostenart: Partial<Record<PlanKostenart, BasisPoints>>;
}

/** Ab diesem Anteil an der Kostenart gilt ein Partner mit Buchungen in nur einem Monat als einmalig (25 %) */
const AUSREISSER: BasisPoints = 2_500;

const NEUTRAL: ReadonlySet<PlanKostenart> = new Set(["neutralAufwand", "neutralErtrag"]);

const summe = (betraege: readonly Cents[]) => betraege.reduce((s, b) => s + b, 0);

const jeSchluessel = <T>(werte: readonly T[], schluessel: (wert: T) => string): Map<string, T[]> => {
  const gruppen = new Map<string, T[]>();
  for (const wert of werte) gruppen.set(schluessel(wert), [...(gruppen.get(schluessel(wert)) ?? []), wert]);
  return gruppen;
};

/** Die Planzeilen „wie im Vorjahr“ und daneben, was daraus einmalig war */
export function planVorbelegung(ist: readonly PlanIst[], vorgaben: PlanVorgaben): PlanZeile[] {
  const inBasis = ist.filter((i) => i.datum >= vorgaben.basis.von && i.datum <= vorgaben.basis.bis);
  return [...jeSchluessel(inBasis, (i) => i.kostenart).values()].flatMap((posten) => {
    const { einmalig, rest } = trenneEinmaliges(posten);
    const zeile = (teil: readonly PlanIst[], herkunft: Pick<PlanZeile, "herkunftId" | "bezeichnung" | "ausgenommen">, voll: boolean): PlanZeile[] => {
      const kostenart = posten[0]!.kostenart;
      const basis = basisJeMonat(teil, vorgaben, voll);
      const jahreswert = planJahreswert(summe(basis), vorgaben.reglerJeKostenart[kostenart] ?? vorgaben.regler);
      const betraege = verteilePlan(jahreswert, voll && vorgaben.verteilung === "gleichmaessig" ? basis.map(() => 0) : basis);
      return basis.every((b) => b === 0) ? [] : [{ kostenart, herkunft: "vorjahr", basis, betraege, ...herkunft }];
    };
    return [
      ...zeile(rest, { herkunftId: null, bezeichnung: "", ausgenommen: null }, true),
      ...einmalig.flatMap(({ partner, grund, posten: teil }) =>
        zeile(teil, { herkunftId: partner?.id ?? null, bezeichnung: partner?.name ?? "", ausgenommen: grund }, false),
      ),
    ];
  });
}

interface Einmaliges {
  partner: PlanPartner | null;
  grund: string;
  posten: PlanIst[];
}

/** Trennt die Posten einer Kostenart nach festen Regeln in Einmaliges und den Rest */
function trenneEinmaliges(posten: readonly PlanIst[]): { einmalig: Einmaliges[]; rest: PlanIst[] } {
  const abgaenge = [
    ...jeSchluessel(
      posten.filter((p) => p.restbuchwert),
      (p) => p.restbuchwert!.id,
    ).values(),
  ].map((teil) => ({
    partner: teil[0]!.restbuchwert!,
    grund: "Restbuchwert einer Anlage",
    posten: teil,
  }));
  const uebrige = posten.filter((p) => !p.restbuchwert);
  if (NEUTRAL.has(posten[0]!.kostenart)) {
    return { einmalig: uebrige.length > 0 ? [...abgaenge, { partner: null, grund: "Betriebs- oder periodenfremd", posten: uebrige }] : abgaenge, rest: [] };
  }
  const jePartner = [
    ...jeSchluessel(
      uebrige.filter((p) => p.partner),
      (p) => p.partner!.schluessel,
    ).values(),
  ];
  // Je Partner saldiert: Ein Storno hebt seine Buchung auf und ist keine Erstattung
  const erstattungen = jePartner.filter((teil) => summe(teil.map((p) => p.betrag)) < 0);
  const kosten = summe(uebrige.map((p) => p.betrag)) - summe(erstattungen.flat().map((p) => p.betrag));
  const ausreisser = jePartner.filter((teil) => {
    const betrag = summe(teil.map((p) => p.betrag));
    return betrag * 10_000 > kosten * AUSREISSER && betrag > 0 && monateMitBetrag(teil) === 1;
  });
  const alsEinmalig = (gruppen: PlanIst[][], grund: string) => gruppen.map((teil) => ({ partner: teil[0]!.partner!, grund, posten: teil }));
  const einmalig = [
    ...abgaenge,
    ...alsEinmalig(erstattungen, "Erstattung"),
    ...alsEinmalig(ausreisser, "Nur in einem Monat und mehr als ein Viertel der Kostenart"),
  ];
  const raus = new Set(einmalig.flatMap((e) => e.posten));
  return { einmalig, rest: uebrige.filter((p) => !raus.has(p)) };
}

/** Zahl der Monate, in denen nach Stornos etwas übrig bleibt */
const monateMitBetrag = (posten: readonly PlanIst[]) =>
  [...jeSchluessel(posten, (p) => p.datum.slice(0, 7)).values()].filter((teil) => summe(teil.map((p) => p.betrag)) !== 0).length;

/**
 * Die Basis in den Monaten des Planjahres, je Kalendermonat. Hat die Basis weniger als zwölf Monate (nach der Gründung), bekommt
 * ein fehlender Monat bei Laufendem (`voll`) den Durchschnitt der vorhandenen, sonst fiele das Planjahr zu niedrig aus.
 */
function basisJeMonat(posten: readonly PlanIst[], { basis, jahr }: PlanVorgaben, voll: boolean): Cents[] {
  const jeMonat = new Map(planMonate(basis).map((monat) => [monat.slice(5, 7), 0]));
  for (const p of posten) jeMonat.set(p.datum.slice(5, 7), (jeMonat.get(p.datum.slice(5, 7)) ?? 0) + p.betrag);
  const durchschnitt = voll ? Math.round(summe([...jeMonat.values()]) / jeMonat.size) : 0;
  return planMonate(jahr).map((monat) => jeMonat.get(monat.slice(5, 7)) ?? durchschnitt);
}
