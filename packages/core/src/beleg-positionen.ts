import { belegAnteile, bruttoAnteile } from "./beleg-anteile.ts";
import { PRIVATENTNAHME, type ExpenseCategory } from "./kontenplan.ts";
import { taxOf, type BasisPoints, type Cents, type Prozent } from "./money.ts";

/*
 * Positionen eines Belegs (#1975, docs/adr/belege-positionen.md): Jeder Beleg besteht aus Positionen mit Kategorie, Satz,
 * Netto und Steuer; ein Privatanteil ist eine Position `privatentnahme`. Hier steht, wie aus der früheren Form
 * „Beträge je Satz, eine Kategorie und ein Privatanteil in Prozent“ Positionen werden und zurück, und wie die Beträge je
 * Satz aus den Positionen folgen.
 *
 * Aus der früheren Form entstehen die Positionen nach der Regel der Steuerberatung (bruttoAnteile): der Privatanteil je
 * Satz kaufmännisch gerundet vom Brutto, seine Steuer der gerundete Anteil an der Steuer, betrieblich der Rest. Nach
 * derselben Regel spaltet privatanteilAbspalten eine einzelne Position ab. Bis dahin waren Netto und Steuer je für sich
 * gerundet (belegAnteile); so hat die Migration 0352 offene Belege überführt, und so rechnen festgeschriebene Belege mit
 * Privatanteil am Beleg weiter. privatanteilDerPositionen erkennt beide Rundungen.
 */

/** Eine Position, soweit die Beträge sie brauchen; ohne Kategorie ist der Entwurf noch nicht zugeordnet */
export interface Satzposition {
  category: ExpenseCategory | null;
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  /** Nur bei Fremdwährung: Netto der Position laut Beleg */
  originalNet?: Cents | null;
  /** Nur an einem Privatanteil: Platz (ab 1) seiner Ausgangsposition in derselben Liste (verweisIssues) */
  parentId?: number | null;
}

/** Satz einer Position, wenn der Beleg noch keine Beträge hat: die Kategorie soll trotzdem stehen bleiben */
const SATZ_OHNE_BETRAEGE: BasisPoints = 1900;

const istEntnahme = (zeile: { category: string | null }) => zeile.category === PRIVATENTNAHME;

/**
 * Positionen aus der früheren Form eines Belegs: je Satz eine Position der Kategorie, mit Privatanteil daneben eine
 * Position `privatentnahme` mit dem privaten Teil von Netto und Steuer, bei Fremdwährung auch des Nettos laut Beleg. Die
 * Entnahme folgt ihrer Position und verweist auf sie (`parentId`). Die betriebliche Position bleibt auch mit 0
 * stehen (100 % privat), damit die Kategorie erhalten bleibt; eine Entnahme ganz ohne Betrag entfällt. Ohne Beträge,
 * aber mit Kategorie steht eine Position zu 19 % mit 0.
 */
export function positionenAusSaetzen(
  category: ExpenseCategory | null,
  privateShare: Prozent,
  amounts: readonly { taxRate: BasisPoints; net: Cents; tax: Cents; originalNet?: Cents | null }[],
): Satzposition[] {
  if (amounts.length === 0) return category ? [{ category, taxRate: SATZ_OHNE_BETRAEGE, net: 0, tax: 0 }] : [];
  const result: Satzposition[] = [];
  for (const { taxRate, net, tax, originalNet } of amounts) {
    const { business, private: privat } = bruttoAnteile({ net, tax }, privateShare);
    // Das Netto laut Beleg gewichtet nur die Verteilung des Euro-Nettos, wenn der Kurs da ist; ohne Steuer daneben
    const original = originalNet === undefined || originalNet === null ? null : belegAnteile(originalNet, privateShare);
    const mitOriginal = (betrag: Cents | undefined) => (original ? { originalNet: betrag! } : {});
    result.push({ category, taxRate, ...business, ...mitOriginal(original?.business) });
    if (privat.net === 0 && privat.tax === 0 && (original?.private ?? 0) === 0) continue;
    // Altbestand mit Kategorie privatentnahme am Beleg: eine Entnahme gehört zu keiner Entnahme (verweisIssues)
    const verweis = category === PRIVATENTNAHME ? {} : { parentId: result.length };
    result.push({ category: PRIVATENTNAHME, taxRate, ...privat, ...mitOriginal(original?.private), ...verweis });
  }
  return result;
}

/**
 * Was gegen die Verweise der Privatanteile auf ihre Ausgangsposition spricht (#1975); leere Liste = sie passen.
 * `parentId` ist der Platz (ab 1) der Ausgangsposition in derselben Liste, also immer im selben Beleg. Ein Anteil ist
 * eine Entnahme mit dem Satz seiner Position, die Position ist selbst weder Anteil noch Entnahme, und sie hat höchstens
 * einen Anteil. Dieselben Regeln prüft die Datenbank (Trigger haben_check_split_parent_id).
 */
export function verweisIssues(positionen: readonly { category: string | null; taxRate: BasisPoints; parentId?: number | null }[]): string[] {
  const issues: string[] = [];
  const gesehen = new Set<number>();
  positionen.forEach((position, i) => {
    const von = position.parentId;
    if (von === undefined || von === null) return;
    const name = `Position ${i + 1}`;
    const ausgang = Number.isInteger(von) && von !== i + 1 ? positionen[von - 1] : undefined;
    if (!ausgang) {
      issues.push(`${name}: Der Privatanteil verweist auf keine andere Position dieses Belegs`);
      return;
    }
    if (!istEntnahme(position)) issues.push(`${name}: Nur eine Privatentnahme kann zu einer anderen Position gehören`);
    if (istEntnahme(ausgang) || (ausgang.parentId ?? null) !== null)
      issues.push(`${name}: Ein Privatanteil gehört zu einer Position, die selbst keine Entnahme ist`);
    if (ausgang.taxRate !== position.taxRate) issues.push(`${name}: Ein Privatanteil hat den Steuersatz seiner Position`);
    if (gesehen.has(von)) issues.push(`Position ${von} hat mehr als einen Privatanteil`);
    gesehen.add(von);
  });
  return issues;
}

/**
 * Die eine betriebliche Kontierung der Positionen, neben beliebig vielen Entnahmen: die erste betriebliche Position, wenn
 * alle betrieblichen denselben Schlüssel haben (Standard: die Kategorie; der Server nimmt Kategorie und eigenes Konto).
 * null bei zwei Kontierungen, nur Entnahmen oder ohne Positionen. Ein solcher Beleg bucht wie ein Beleg mit einer
 * Kategorie (documentPosting), sonst wie eine Aufteilung (documentSplitPosting).
 */
export function einzigeKontierung<Z extends { category: string | null }>(
  zeilen: readonly Z[],
  schluessel: (zeile: Z) => string = (zeile) => String(zeile.category),
): Z | null {
  const betrieb = zeilen.filter((zeile) => !istEntnahme(zeile));
  const erste = betrieb[0];
  if (!erste) return null;
  return betrieb.every((zeile) => schluessel(zeile) === schluessel(erste)) ? erste : null;
}

const PROZENTE: Prozent[] = Array.from({ length: 100 }, (_, i) => i + 1);

/**
 * Der Privatanteil in Prozent, aus dem diese Positionen entstanden sein können (positionenAusSaetzen, vom Brutto oder mit
 * der früheren Rundung von Netto und Steuer je für sich, siehe oben), für die Ansicht in der früheren Form: 0 ohne
 * Entnahme, null, wenn keine Prozentzahl genau diese Positionen ergibt oder ein Satz mehr
 * als eine betriebliche Position oder Entnahme hat. Die Kontierung prüft einzigeKontierung. Ergeben mehrere Sätze
 * dieselben Positionen (kleine Beträge), gilt der erste aus `vorschlag`, etwa die Vorgabe der Firmendaten.
 */
export function privatanteilDerPositionen(
  zeilen: readonly { category: string | null; taxRate: BasisPoints; net: Cents; tax: Cents }[],
  vorschlag: readonly Prozent[] = [],
): Prozent | null {
  const je = saetzeDerPositionen(zeilen);
  if (je === null) return null;
  if (je.every((satz) => satz.entnahme === null)) return 0;
  const passt = (prozent: Prozent) =>
    je.every(({ ganz, entnahme }) => {
      const privat = entnahme ?? { net: 0, tax: 0 };
      return [bruttoAnteile(ganz, prozent).private, frueherePrivat(ganz, prozent)].some((teil) => gleich(teil, privat));
    });
  return [...vorschlag, ...PROZENTE].find(passt) ?? null;
}

/**
 * Ob die Positionen mit der früheren Rundung (Netto und Steuer je für sich, wie die Migration 0352) gespeichert sind und
 * nicht mit der Regel vom Brutto: dann bucht der Beleg so, und die Vorschau muss es auch so rechnen. Ergeben beide
 * Rundungen dasselbe, ist es nicht die frühere.
 */
export function jeFuerSichGerundet(zeilen: readonly { category: string | null; taxRate: BasisPoints; net: Cents; tax: Cents }[], prozent: Prozent): boolean {
  const je = saetzeDerPositionen(zeilen);
  if (je === null || prozent === 0) return false;
  return je.some(
    ({ ganz, entnahme }) => entnahme !== null && gleich(frueherePrivat(ganz, prozent), entnahme) && !gleich(bruttoAnteile(ganz, prozent).private, entnahme),
  );
}

const gleich = (a: { net: Cents; tax: Cents }, b: { net: Cents; tax: Cents }) => a.net === b.net && a.tax === b.tax;

/** Der private Teil mit der früheren Rundung: Netto und Steuer je für sich (belegAnteile) */
const frueherePrivat = (ganz: { net: Cents; tax: Cents }, prozent: Prozent) => ({
  net: belegAnteile(ganz.net, prozent).private,
  tax: belegAnteile(ganz.tax, prozent).private,
});

/**
 * Je Satz das Ganze (betriebliche Position plus Entnahme) und die Entnahme; null, wenn ein Satz nicht genau eine
 * betriebliche Position und höchstens eine Entnahme hat
 */
function saetzeDerPositionen(
  zeilen: readonly { category: string | null; taxRate: BasisPoints; net: Cents; tax: Cents }[],
): { ganz: { net: Cents; tax: Cents }; entnahme: { net: Cents; tax: Cents } | null }[] | null {
  const saetze = new Map<BasisPoints, { betrieb: { net: Cents; tax: Cents }[]; entnahme: { net: Cents; tax: Cents }[] }>();
  for (const zeile of zeilen) {
    const satz = saetze.get(zeile.taxRate) ?? { betrieb: [], entnahme: [] };
    (istEntnahme(zeile) ? satz.entnahme : satz.betrieb).push(zeile);
    saetze.set(zeile.taxRate, satz);
  }
  const je = [...saetze.values()];
  if (je.some((satz) => satz.betrieb.length !== 1 || satz.entnahme.length > 1)) return null;
  return je.map(({ betrieb: [b], entnahme: [e] }) => ({
    ganz: { net: b!.net + (e?.net ?? 0), tax: b!.tax + (e?.tax ?? 0) },
    entnahme: e ? { net: e.net, tax: e.tax } : null,
  }));
}

/**
 * Beträge je Satz aus den Positionen: das Netto summiert, die Steuer kaufmännisch aus dem Netto, außer `steuer` nennt sie
 * für den Satz. Maßgeblich ist der Steuerbetrag laut Rechnung je Satz (§ 14 Abs. 4 Nr. 8 UStG); je Position gerundet
 * wiche die Summe um Cents ab, deshalb lässt er sich je Satz korrigieren. Absteigend nach Satz.
 */
export function betraegeAusPositionen(
  positionen: readonly { taxRate: BasisPoints; net: Cents }[],
  steuer: readonly { taxRate: BasisPoints; tax: Cents }[] = [],
): { taxRate: BasisPoints; net: Cents; tax: Cents }[] {
  const netto = new Map<BasisPoints, Cents>();
  for (const { taxRate, net } of positionen) netto.set(taxRate, (netto.get(taxRate) ?? 0) + net);
  return [...netto.entries()]
    .sort(([a], [b]) => b - a)
    .map(([taxRate, net]) => ({ taxRate, net, tax: steuer.find((s) => s.taxRate === taxRate)?.tax ?? taxOf(net, taxRate) }));
}

/**
 * Rest zum Gesamt laut Beleg (#1975, `documents.stated_gross`): das Gesamt minus Brutto der Positionen, beides in
 * Belegwährung; null, wenn der Beleg kein Gesamt nennt. Ohne Toleranz, jeder Cent zählt. `saetze` sind die Beträge je
 * Satz der Positionen (betraegeAusPositionen), bei Fremdwährung laut Beleg. Bei § 13b und Erwerb zahlt man nur netto;
 * die selbst berechnete Steuer gehört nicht zum Gesamt (wie totalsOf). Gebucht wird immer die Summe der Positionen.
 */
export function restLautBeleg(statedGross: Cents | null, saetze: readonly { net: Cents; tax: Cents }[], steuerSelbstBerechnet = false): Cents | null {
  if (statedGross === null) return null;
  const brutto = saetze.reduce((summe, satz) => summe + satz.net + (steuerSelbstBerechnet ? 0 : satz.tax), 0);
  return statedGross - brutto;
}
