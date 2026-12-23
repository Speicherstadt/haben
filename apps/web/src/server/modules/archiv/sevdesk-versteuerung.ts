import { datumDeutsch, kalenderjahr, monthsOfPeriod, periodLabel, type Gewinnermittlungsart, type Versteuerung } from "@haben/core";
import type { SevSettingsChange } from "@haben/import";

/*
 * Versteuerungsart in sevDesk gegen die Einstellung in Haben (#472), aus zwei Quellen:
 *
 * - Die übermittelten Voranmeldungen (`actualTaxation` in GET /VatReport, siehe packages/import/src/sevdesk/voranmeldung.ts)
 *   nennen sie je Zeitraum; ein Wechsel zwischen Jahren zeigt sich als Wechsel zwischen Voranmeldungen.
 * - Der Verlauf der Buchhaltungseinstellungen (#3629, packages/import/src/sevdesk/einstellungen.ts) nennt dazu
 *   Kleinunternehmer und Gewinnermittlung, aber nur den Tag der Änderung, nicht ab welchem Monat sie galt.
 *
 * Haben warnt nur, es stellt nichts um.
 */

export type SevVatTaxation = {
  year: number;
  /** wie vat_returns.month: 1–12 Monat, 41–44 Quartal; null bei unbekanntem Zeitraum */
  month: number | null;
  periodText: string;
  submittedAt: Date | null;
  /** null, wenn die Voranmeldung die Versteuerung nicht nennt */
  actualTaxation: boolean | null;
  corrected: boolean;
  externalId: string;
};

type Zeitraum = { year: number; label: string; versteuerung: Versteuerung; first: number; last: number };

export type VersteuerungAbweichung = {
  haben: Versteuerung;
  sevdesk: Versteuerung;
  /** Abweichende Zeiträume, aufeinanderfolgende zusammengefasst, z. B. „4. Quartal 2023 bis März 2025“ */
  zeitraeume: string[];
  /** Erster Zeitraum nach der letzten Abweichung, ab dem sevDesk wie Haben übermittelt hat; null, wenn der jüngste abweicht */
  seitPassend: string | null;
  /** Abweichende Zeiträume je Jahr, zusammengefasst wie oben */
  jahre: Map<number, string[]>;
};

const NAME: Record<Versteuerung, string> = { ist: "Ist", soll: "Soll" };

const monthIndex = (year: number, month: number) => year * 12 + month - 1;

/** Später übermittelt, bei gleichem Zeitpunkt die Berichtigung, sonst fest nach Kennung: unabhängig von der Reihenfolge */
function neuer(a: SevVatTaxation, b: SevVatTaxation): boolean {
  const at = (r: SevVatTaxation) => r.submittedAt?.getTime() ?? 0;
  if (at(a) !== at(b)) return at(a) > at(b);
  if (a.corrected !== b.corrected) return a.corrected;
  return a.externalId > b.externalId;
}

/**
 * Je Zeitraum gilt die zuletzt übermittelte Voranmeldung, auch eine berichtigte. Nennt sie die Versteuerung nicht, ist sie
 * für den Zeitraum unbekannt; eine ältere Voranmeldung tritt dann nicht an ihre Stelle.
 */
function zeitraeume(reports: readonly SevVatTaxation[]): Zeitraum[] {
  const latest = new Map<string, SevVatTaxation>();
  for (const r of reports) {
    const key = `${r.year}/${r.month ?? r.periodText}`;
    const before = latest.get(key);
    if (!before || neuer(r, before)) latest.set(key, r);
  }
  return [...latest.values()]
    .flatMap((r) => (r.actualTaxation == null ? [] : [{ ...r, actualTaxation: r.actualTaxation }]))
    .map((r) => {
      const versteuerung: Versteuerung = r.actualTaxation ? "ist" : "soll";
      if (r.month == null) {
        // Unbekannter Zeitraum: steht für sich, nach dem Jahr einsortiert, und schließt an nichts an
        return { year: r.year, label: `${r.year} (${r.periodText})`, versteuerung, first: monthIndex(r.year, 1) - 0.5, last: Number.NaN };
      }
      const months = monthsOfPeriod({ year: r.year, month: r.month });
      return {
        year: r.year,
        label: periodLabel({ year: r.year, month: r.month }),
        versteuerung,
        first: monthIndex(months[0]!.year, months[0]!.month),
        last: monthIndex(months.at(-1)!.year, months.at(-1)!.month),
      };
    })
    .sort((a, b) => a.first - b.first);
}

/** Folgen aufeinanderfolgender Zeiträume mit derselben Versteuerung; eine Lücke beginnt eine neue Folge */
function folgen(list: readonly Zeitraum[]): Zeitraum[][] {
  const result: Zeitraum[][] = [];
  for (const z of list) {
    const current = result.at(-1);
    const prev = current?.at(-1);
    if (current && prev && prev.versteuerung === z.versteuerung && z.first === prev.last + 1) current.push(z);
    else result.push([z]);
  }
  return result;
}

const spanne = (run: readonly Zeitraum[]) => (run.length === 1 ? run[0]!.label : `${run[0]!.label} bis ${run.at(-1)!.label}`);

const abweichend = (list: readonly Zeitraum[], haben: Versteuerung) =>
  folgen(list)
    .filter((run) => run[0]!.versteuerung !== haben)
    .map(spanne);

/** Wo sevDesk anders versteuert hat als Haben; null, wenn alles passt oder keine Voranmeldung die Art nennt */
export function versteuerungAbweichung(reports: readonly SevVatTaxation[], haben: Versteuerung): VersteuerungAbweichung | null {
  const list = zeitraeume(reports);
  const anders = abweichend(list, haben);
  if (anders.length === 0) return null;
  const jahre = new Map<number, string[]>();
  for (const year of new Set(list.map((z) => z.year))) {
    const imJahr = abweichend(
      list.filter((z) => z.year === year),
      haben,
    );
    if (imJahr.length > 0) jahre.set(year, imJahr);
  }
  const letzteAbweichung = list.findLastIndex((z) => z.versteuerung !== haben);
  return {
    haben,
    sevdesk: haben === "ist" ? "soll" : "ist",
    zeitraeume: anders,
    seitPassend: list[letzteAbweichung + 1]?.label ?? null,
    jahre,
  };
}

/** Hinweis über dem Abgleich: was abweicht, ab wann, und dass die Einstellung bei der Person liegt */
export function versteuerungHinweis(a: VersteuerungAbweichung): string {
  const seit = a.seitPassend ? ` Seit ${a.seitPassend} übermittelt sevDesk wie Haben nach ${NAME[a.haben]}.` : "";
  return (
    `sevDesk hat nach ${NAME[a.sevdesk]} übermittelt, Haben steht auf ${NAME[a.haben]}: ${a.zeitraeume.join(", ")}.${seit} ` +
    "Dort kann die Umsatzsteuer je Monat von den Voranmeldungen abweichen. Haben stellt nichts selbst um."
  );
}

/** Hinweis im Jahr: welche Zeiträume des Jahres abweichen */
export function versteuerungJahrHinweis(a: VersteuerungAbweichung, year: number): string | null {
  const imJahr = a.jahre.get(year);
  if (!imJahr) return null;
  return `In sevDesk nach ${NAME[a.sevdesk]} übermittelt: ${imJahr.join(", ")}. Haben rechnet nach ${NAME[a.haben]}; die Umsatzsteuer je Monat kann dort von den Voranmeldungen abweichen.`;
}

// ------------------------------------------------------------ Verlauf der Einstellungen (#3629)

/** Was Haben für ein Jahr eingestellt hat */
export type HabenEinstellungen = {
  versteuerung: Versteuerung;
  kleinunternehmerAm: (date: string) => boolean;
  gewinnermittlungImJahr: (year: number) => Gewinnermittlungsart;
};

/** Ein Stand im Jahr: ab dem Tag der Änderung (JJJJ-MM-TT), null ab Jahresbeginn */
type Abschnitt = { ab: string | null; value: boolean };

/**
 * Stände eines Feldes im Jahr: der vom Jahresbeginn samt einer Änderung am 1. Januar, dann jede weitere Änderung im Jahr.
 * Mehrere Änderungen an einem Tag zählen als die letzte; vor der ersten Änderung überhaupt gilt ihr Stand (Anlegen des Kontos).
 */
function abschnitte(changes: readonly SevSettingsChange[], year: number, pick: (c: SevSettingsChange) => boolean | null): Abschnitt[] {
  const known = changes.flatMap((c) => {
    const value = pick(c);
    return value == null ? [] : [{ day: c.at.slice(0, 10), value }];
  });
  const days = [...new Map(known.map((c) => [c.day, c.value])).entries()].map(([ab, value]) => ({ ab, value }));
  const ersterTag = tageImJahr(year)[0]!;
  const start = days.findLast((d) => d.ab <= ersterTag) ?? days[0];
  if (!start) return [];
  const list: Abschnitt[] = [{ ab: null, value: start.value }, ...days.filter((d) => kalenderjahr(d.ab) === year && d.ab > start.ab)];
  return list.filter((a, i) => i === 0 || a.value !== list[i - 1]!.value);
}

/** Alle Tage des Jahres als JJJJ-MM-TT */
function tageImJahr(year: number): string[] {
  const count = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10));
}

const stand = (list: readonly Abschnitt[], name: (v: boolean) => string) =>
  list.map((a) => (a.ab ? `ab ${datumDeutsch(a.ab)} ${name(a.value)}` : name(a.value))).join(", ");

/**
 * Hinweis im Jahr, wenn sevDesk laut Verlauf der Einstellungen anders stand als Haben: Versteuerung, Kleinunternehmer,
 * Gewinnermittlung; null, wenn alles passt oder der Verlauf fehlt. `ohneVersteuerung`, wenn die Voranmeldungen des Jahres
 * die Versteuerung schon nennen: Sie zeigen, was übermittelt wurde, und eine gleichbleibende Versteuerung steht nicht zweimal.
 */
export function einstellungenJahrHinweis(
  changes: readonly SevSettingsChange[],
  year: number,
  haben: HabenEinstellungen,
  { ohneVersteuerung = false } = {},
): string | null {
  const teile: string[] = [];
  const ist = abschnitte(changes, year, (c) => c.ist);
  // Ein Wechsel im Jahr bleibt stehen: Sein Tag steht in keiner Voranmeldung
  if (!(ohneVersteuerung && ist.length === 1) && ist.some((a) => (a.value ? "ist" : "soll") !== haben.versteuerung)) {
    teile.push(`Versteuerung ${stand(ist, (v) => (v ? "Ist" : "Soll"))} (Haben: ${NAME[haben.versteuerung]})`);
  }
  const ku = abschnitte(changes, year, (c) => c.kleinunternehmer);
  // Tag für Tag, weil Haben und sevDesk an verschiedenen Tagen wechseln können
  const tage = tageImJahr(year);
  const kuAm = (day: string) => ku.findLast((a) => a.ab == null || a.ab <= day)?.value;
  if (ku.length > 0 && tage.some((d) => haben.kleinunternehmerAm(d) !== kuAm(d))) {
    const habenKu = new Set(tage.map(haben.kleinunternehmerAm));
    const habenText = habenKu.size > 1 ? "wechselt im Jahr" : habenKu.has(true) ? "Kleinunternehmer" : "regelbesteuert";
    teile.push(`${stand(ku, (v) => (v ? "Kleinunternehmer" : "regelbesteuert"))} (Haben: ${habenText})`);
  }
  const euer = abschnitte(changes, year, (c) => c.euer);
  const habenEuer = haben.gewinnermittlungImJahr(year) === "euer";
  if (euer.some((a) => a.value !== habenEuer)) {
    teile.push(`Gewinnermittlung ${stand(euer, (v) => (v ? "EÜR" : "GuV"))} (Haben: ${habenEuer ? "EÜR" : "Bilanz"})`);
  }
  if (teile.length === 0) return null;
  return (
    `In den Einstellungen von sevDesk ${year}: ${teile.join("; ")}. ` +
    "sevDesk nennt den Tag der Änderung, nicht ab welchem Monat sie galt. Prüfe die Einstellungen in Haben. Haben stellt nichts selbst um."
  );
}
