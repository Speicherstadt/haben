import { addDays, kalenderjahr, stichtagVerschoben } from "@haben/core";
import { isoDate, resolveDate, ueberWirtschaftsjahr } from "./datev-datum.ts";
import type { DatevBooking, DatevHeader, DatevStack } from "./datev.ts";

/*
 * BuchhaltungsButler exportiert mehrere Wirtschaftsjahre in einem Buchungsstapel, das Belegdatum steht darin nur als TTMM.
 * Das Jahr folgt aus der Reihenfolge der Zeilen (nach Datum sortiert), aber nur, wenn alles zusammenpasst.
 */

interface Datumsangaben {
  line: number;
  /** „Belegdatum“, TTMM (führende Null darf fehlen) oder TTMMJJJJ */
  datum: string;
  /** „Datum Zuord. Steuerperiode“, TTMMJJJJ oder leer */
  steuerperiode: string;
}

/**
 * Belegdaten mit Jahr, oder der Grund, warum es nicht feststeht. Jeder Rücksprung von Tag und Monat ist ein Jahreswechsel;
 * es müssen so viele sein, wie der Zeitraum im Kopf Jahreswechsel hat. Ein unsortierter Stapel sähe genauso aus, deshalb
 * muss zusätzlich in jedem Jahr eine Zeile das Jahr nennen und keine widersprechen: das volle Belegdatum oder die
 * Steuerperiode, wenn sie auf denselben Tag und Monat fällt.
 */
function belegdatenMitJahr(zeilen: Datumsangaben[], header: DatevHeader): { daten: string[] } | { grund: string } {
  const von = header.dateFrom ?? header.fiscalYearStart;
  const bis = header.dateTo ?? von;
  const [erstes, letztes] = [kalenderjahr(von), kalenderjahr(bis)];
  const gelesen: { line: number; jahr: number; iso: string | null; text: string; genannt: number | null }[] = [];
  const daten: string[] = [];
  // let: Cursor über die Zeilen; jeder Rücksprung zählt das Jahr weiter
  let [jahr, vorher] = [erstes, ""];
  for (const { line, datum, steuerperiode } of zeilen) {
    const m = /^(\d{2})(\d{2})(\d{4})?$/.exec(datum.length === 3 ? `0${datum}` : datum);
    if (!m) {
      // Unlesbar: resolveDate meldet die Zeile
      daten.push(datum);
      continue;
    }
    const [tag, monat] = [m[1]!, m[2]!];
    // In einem einzigen Kalenderjahr sagt die Reihenfolge nichts über das Jahr
    if (erstes !== letztes && monat + tag < vorher) jahr++;
    vorher = monat + tag;
    const genannt = m[3] ?? (/^\d{8}$/.test(steuerperiode) && steuerperiode.startsWith(tag + monat) ? steuerperiode.slice(4) : null);
    const iso = isoDate(jahr, Number(monat), Number(tag));
    gelesen.push({ line, jahr, iso, text: `${tag}.${monat}.${jahr}`, genannt: genannt === null ? null : Number(genannt) });
    daten.push(tag + monat + String(jahr));
  }
  const jahre = letztes - erstes + 1;
  if (jahr !== letztes) return { grund: `die Reihenfolge der Zeilen ergibt ${jahr - erstes + 1} statt ${jahre} Kalenderjahre` };
  const widerspruch = gelesen.find((z) => z.genannt !== null && z.genannt !== z.jahr);
  if (widerspruch) return { grund: `Zeile ${widerspruch.line} nennt ${widerspruch.genannt}, nach der Reihenfolge wäre es ${widerspruch.jahr}` };
  const ausserhalb = gelesen.find(({ iso }) => !iso || iso < von || iso > bis);
  if (ausserhalb) return { grund: `Zeile ${ausserhalb.line} (${ausserhalb.text}) liegt außerhalb des Zeitraums` };
  const bestaetigt = new Set(gelesen.map((z) => z.genannt));
  const offen = Array.from({ length: jahre }, (_, i) => erstes + i).find((j) => !bestaetigt.has(j));
  if (jahre > 1 && offen !== undefined) return { grund: `das Jahr ${offen} bestätigt keine Zeile mit „Datum Zuord. Steuerperiode“` };
  return { daten };
}

/**
 * Belegdatum je Zeile. Reicht der Stapel über ein Wirtschaftsjahr hinaus, kommt das Jahr aus der Reihenfolge der Zeilen
 * (`mehrereJahre`); steht es nicht fest, lehnt resolveDate die erste Zeile ohne Jahr ab.
 */
export function belegdatumLeser(zeilen: Datumsangaben[], header: DatevHeader, mehrereJahre: boolean, warnings: string[]) {
  const ohneJahr = zeilen.some((z) => z.datum.length <= 4);
  const ergebnis = mehrereJahre && ohneJahr && ueberWirtschaftsjahr(header) ? belegdatenMitJahr(zeilen, header) : { grund: "" };
  return (i: number, where: string) =>
    "daten" in ergebnis ? resolveDate(ergebnis.daten[i]!, header, where, warnings) : resolveDate(zeilen[i]!.datum, header, where, warnings, ergebnis.grund);
}

export interface DatevJahresstapel {
  /** Kalenderjahr des Beginns; es steht in den Kennungen (`2025/799`), wie bei einem Stapel nur für dieses Jahr */
  jahr: number;
  fiscalYearStart: string;
  dateFrom: string | null;
  dateTo: string | null;
  bookings: DatevBooking[];
}

/** Die Buchungen je Wirtschaftsjahr, mit dem Zeitraum, den ein Export nur für dieses Jahr im Kopf hätte. */
export function stapelJeWirtschaftsjahr({ header, bookings }: DatevStack): DatevJahresstapel[] {
  const { fiscalYearStart, dateFrom, dateTo } = header;
  const einer = { jahr: kalenderjahr(dateFrom ?? fiscalYearStart), fiscalYearStart, dateFrom, dateTo, bookings };
  if (!dateTo || !ueberWirtschaftsjahr(header)) return [einer];
  const basis = kalenderjahr(fiscalYearStart);
  const beginne = Array.from({ length: kalenderjahr(dateTo) - basis + 1 }, (_, i) =>
    i === 0 ? fiscalYearStart : addDays(stichtagVerschoben(addDays(fiscalYearStart, -1), i), 1),
  ).filter((beginn) => beginn <= dateTo);
  const indexZu = (datum: string) => {
    const i = kalenderjahr(datum) - basis;
    return Math.min(datum >= (beginne[i] ?? dateTo) ? i : i - 1, beginne.length - 1);
  };
  const erster = dateFrom ? Math.max(indexZu(dateFrom), 0) : 0;
  // Daten außerhalb des Zeitraums zählen zum ersten oder letzten Jahr, damit keine Buchung wegfällt
  const jeJahr = new Map<number, DatevBooking[]>();
  for (const b of bookings) {
    const i = Math.max(indexZu(b.date), erster);
    const imJahr = jeJahr.get(i);
    if (imJahr) imJahr.push(b);
    else jeJahr.set(i, [b]);
  }
  if (jeJahr.size === 0) return [einer];
  return [...jeJahr]
    .sort(([a], [b]) => a - b)
    .map(([i, imJahr]) => {
      const von = i === erster && dateFrom ? dateFrom : beginne[i]!;
      const naechster = beginne[i + 1];
      return { jahr: kalenderjahr(von), fiscalYearStart: beginne[i]!, dateFrom: von, dateTo: naechster ? addDays(naechster, -1) : dateTo, bookings: imJahr };
    });
}
