import { datumDeutsch } from "@haben/core";
import { PERSONENKONTO_LABEL, type PersonenkontoRolle } from "@haben/core";
import type { DatevExportEntry } from "./datev-export.ts";

/**
 * Personenkonten im DATEV-Buchungsstapel (#327, Entwurf in #270): Das Journal von Haben bucht offene Posten auf den
 * Sammelkonten (Forderungen bzw. Verbindlichkeiten aus Lieferungen und Leistungen). Für den Export setzt diese Funktion
 * die Nummer des Kontakts der Quelle ein: Rechnung → Debitor des Kunden, Beleg → Kreditor des Lieferanten, Zahlung und
 * Ausbuchung über die zugeordnete Rechnung bzw. den Beleg. Maßgeblich ist die Herkunft, nicht das Vorzeichen; jede
 * Zeile wird ersetzt, nicht ergänzt, so steht jeder Betrag nur einmal im Stapel. Fehlt eine Angabe, lehnt der Export
 * mit der Liste der Vorgänge ab, statt still auf das Sammelkonto zu buchen. Ausgenommen sind Buchung und Gegenbuchung
 * (Storno): Ohne Personenkonto bleiben sie auf dem Sammelkonto und heben sich dort auf, so gibt Storno und Neuerfassung
 * eines gebuchten Belegs ohne Lieferanten den Export frei. Das gilt auch über die Jahresgrenze (Storno am Tag des Stornos,
 * wenn der Zeitraum schon gemeldet ist): Der Betrag wird auf dem Sammelkonto vorgetragen und dort ausgeglichen (#452). Eröffnungsbuchungen (Restsaldo
 * aus der Vorgänger-Buchhaltung, etwa aus einem DATEV-Stapel) bleiben ebenfalls auf dem Sammelkonto; so entschieden in
 * #452, weil sie keine Rechnung und keinen Beleg haben.
 *
 * Sammelkreditor (#1439): Ist in den Einstellungen einer eingetragen, gehen ein Beleg ohne Lieferanten aus den Kontakten
 * und seine Zahlungen auf ihn statt in die Ablehnung, etwa Parkschein oder Tankquittung. Nur Belege: Eine Rechnung ohne
 * Kunden, ein Lieferant ohne Kreditor und eine Buchung auf dem Sammelkonto ohne Vorgang lehnt der Export weiter ab.
 * Auch Buchung und Storno eines solchen Belegs gehen auf ihn, wie beim Kreditor eines Lieferanten: Die Ausnahme oben gilt
 * nur ohne Personenkonto. Sonst stünde das Original unstorniert im Stapel seines Zeitraums auf dem Sammelkreditor, sein
 * späterer Storno auf dem Sammelkonto, und ein erneuter Export desselben Zeitraums brächte nach dem Storno andere Konten.
 * Ein Storno-Paar aus der Zeit davor stand auf dem Sammelkonto; deshalb fragt das erste Eintragen für Jahre mit solchen
 * Paaren nach einer Bestätigung (sammelkreditorBetroffen in @haben/core). Die Eröffnung bleibt auf dem Sammelkonto.
 * Kein Kontakt trägt den Sammelkreditor, er steht deshalb nicht
 * in `verwendet` und wird nicht festgeschrieben. Bereich der Kreditoren: DATEV-Kontenrahmen SKR 03 und SKR 04, gültig für
 * 2026, jeweils S. 36 (PERSONENKONTO_BEREICH).
 */

export interface PersonenkontoBezug {
  /** Wie die Ablehnung den Vorgang nennt, etwa „Rechnung RE-2026-0001“ */
  vorgang: string;
  /** Debitor für Rechnungen und alles dazu, Kreditor für Belege */
  rolle: PersonenkontoRolle;
  /** Kontakt der Quelle; null = Vorgang ohne Kontakt */
  kontakt: { name: string; nummer: number | null } | null;
}

export interface Sammelkonten {
  forderungen: string;
  verbindlichkeiten: string;
}

export type PersonenkontenErgebnis<T extends DatevExportEntry> =
  | { entries: T[]; verwendet: { rolle: PersonenkontoRolle; nummer: number }[] }
  | { probleme: string[] };

const OHNE_KONTAKT: Record<PersonenkontoRolle, string> = { debitor: "ohne Kunden aus den Kontakten", kreditor: "ohne Lieferanten aus den Kontakten" };
const QUELLE: Record<PersonenkontoRolle, string> = { debitor: "Rechnung", kreditor: "Beleg" };

type Personenkonto = { rolle: PersonenkontoRolle; nummer: number; sammelkreditor?: true };

/**
 * Ginge die Buchung mit eingetragenem Sammelkreditor auf ihn (#1439): Sie gehört zu einem Beleg ohne Lieferanten aus den
 * Kontakten und berührt nur das Sammelkonto der Verbindlichkeiten. Dieselbe Bedingung wie in `personenkonto`; der Export
 * fragt damit beim ersten Eintragen nach Jahren, in denen ein Storno-Paar so auf dem Sammelkonto stand.
 */
export function aufSammelkreditor(lines: DatevExportEntry["lines"], bezug: PersonenkontoBezug | null, sammelkonten: Sammelkonten): boolean {
  return (
    bezug?.rolle === "kreditor" &&
    bezug.kontakt === null &&
    lines.some((l) => l.account === sammelkonten.verbindlichkeiten) &&
    !lines.some((l) => l.account === sammelkonten.forderungen)
  );
}

/**
 * Personenkonto einer Buchung oder die Meldung, warum es fehlt; null = die Buchung berührt kein Sammelkonto. Ohne
 * `sammelkreditor` (null) bleibt es bei der Meldung für Belege ohne Lieferanten.
 */
function personenkonto(
  entry: DatevExportEntry,
  bezug: PersonenkontoBezug | null,
  sammelkonten: Sammelkonten,
  sammelkreditor: number | null,
): Personenkonto | string | null {
  const rollen = new Set(
    entry.lines.flatMap((l): PersonenkontoRolle[] =>
      l.account === sammelkonten.forderungen ? ["debitor"] : l.account === sammelkonten.verbindlichkeiten ? ["kreditor"] : [],
    ),
  );
  if (rollen.size === 0) return null;
  for (const rolle of rollen) {
    if (bezug?.rolle === rolle) continue;
    const konto = rolle === "debitor" ? sammelkonten.forderungen : sammelkonten.verbindlichkeiten;
    return `${bezug?.vorgang ?? `Buchung vom ${datumDeutsch(entry.date)} „${entry.description}“`}: Konto ${konto} ohne ${QUELLE[rolle]}`;
  }
  const rolle = bezug!.rolle;
  if (sammelkreditor !== null && aufSammelkreditor(entry.lines, bezug, sammelkonten)) return { rolle, nummer: sammelkreditor, sammelkreditor: true };
  if (!bezug!.kontakt) return `${bezug!.vorgang}: ${OHNE_KONTAKT[rolle]}`;
  if (bezug!.kontakt.nummer === null) return `${bezug!.vorgang}: „${bezug!.kontakt.name}“ hat keinen ${PERSONENKONTO_LABEL[rolle]}`;
  return { rolle, nummer: bezug!.kontakt.nummer };
}

/** Kennung der Buchung und der Buchung, die sie storniert; aus journal_entries.id und reverses_id */
export interface Gegenbuchung extends Pick<DatevExportEntry, "reversesId"> {
  id?: string;
  /** Die Buchung ist storniert, auch durch eine Gegenbuchung in einem anderen Jahr */
  storniert?: boolean;
  /** Eröffnungsbuchung (source_type eroeffnung) oder Vorgang, dessen offener Posten nur in ihr steht: bleibt auf dem Sammelkonto */
  eroeffnung?: boolean;
}

/** Gegenbuchungen und stornierte Buchungen, in diesem Stapel oder mit dem Gegenstück in einem anderen Jahr */
function stornoPaare(entries: readonly Gegenbuchung[]): Set<string> {
  const paare = new Set<string>();
  for (const e of entries) {
    if (!e.id) continue;
    if (e.storniert) paare.add(e.id);
    if (e.reversesId) paare.add(e.id).add(e.reversesId);
  }
  return paare;
}

/** `sammelkreditor`: Kreditor für Belege ohne Lieferanten (#1439); null = solche Belege lehnt der Export ab */
export function personenkontenEinsetzen<T extends DatevExportEntry & Gegenbuchung & { bezug: PersonenkontoBezug | null }>(
  entries: readonly T[],
  sammelkonten: Sammelkonten,
  sammelkreditor: number | null = null,
): PersonenkontenErgebnis<T> {
  const probleme: string[] = [];
  const verwendet = new Map<string, { rolle: PersonenkontoRolle; nummer: number }>();
  const paare = stornoPaare(entries);
  const result = entries.map((entry) => {
    if (entry.eroeffnung) return entry;
    const paar = entry.id !== undefined && paare.has(entry.id);
    const konto = personenkonto(entry, entry.bezug, sammelkonten, sammelkreditor);
    if (konto === null) return entry;
    if (typeof konto === "string") {
      if (!paar && !probleme.includes(konto)) probleme.push(konto);
      return entry;
    }
    if (!konto.sammelkreditor) verwendet.set(`${konto.rolle}:${konto.nummer}`, { rolle: konto.rolle, nummer: konto.nummer });
    const sammelkonto = konto.rolle === "debitor" ? sammelkonten.forderungen : sammelkonten.verbindlichkeiten;
    return { ...entry, lines: entry.lines.map((l) => (l.account === sammelkonto ? { ...l, account: String(konto.nummer) } : l)) };
  });
  return probleme.length > 0 ? { probleme } : { entries: result, verwendet: [...verwendet.values()] };
}
