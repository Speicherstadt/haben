import { germanDay, MONTHS } from "@haben/core";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { addMonths, initialDay, keyStep, monthJump, monthWeeks, outsideBounds, parseIso } from "../lib/date-input.ts";
import { formatMonthValue } from "../lib/month-picker.ts";
import { Icon } from "./Icon.tsx";
import { MonthGrid } from "./MonthPicker.tsx";

const tagesName = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const WOCHENTAGE = [
  ["Mo", "Montag"],
  ["Di", "Dienstag"],
  ["Mi", "Mittwoch"],
  ["Do", "Donnerstag"],
  ["Fr", "Freitag"],
  ["Sa", "Samstag"],
  ["So", "Sonntag"],
] as const;

/** „Dienstag, 3. November 2026“: Name eines Tags im Kalender, enthält die sichtbare Zahl (WCAG 2.5.3) */
function nameDesTags(tag: string): string {
  const datum = parseIso(tag);
  if (!datum) return tag;
  const d = new Date(0);
  d.setUTCFullYear(datum.year, datum.month - 1, datum.day);
  return tagesName.format(d);
}

/**
 * Monat mit Wechsel und Tagesraster (Montag zuerst). Der Fokus steht auf einem Tag (wandernder `tabIndex`): dem gewählten,
 * sonst heute, in die Grenzen gerückt. Tasten nach `keyStep`; Enter und Leertaste wählen über den Knopf selbst. Der
 * Monatstitel öffnet an derselben Stelle das Raster der Monatsauswahl (`MonthGrid`): Ein Monat führt mit demselben Tag
 * zurück zu den Tagen, Esc ohne Wechsel zurück zum Titel.
 */
export function Kalender({
  wert,
  min,
  max,
  tagRef,
  waehle,
}: {
  wert: string;
  min?: string;
  max?: string;
  tagRef: RefObject<HTMLButtonElement | null>;
  waehle: (tag: string) => void;
}) {
  const heute = germanDay(new Date());
  const [fokus, setFokus] = useState(() => initialDay(wert, heute, min, max));
  /** Jahr im Raster der Monate; null zeigt die Tage */
  const [monatsJahr, setMonatsJahr] = useState<number | null>(null);
  // Wohin der Fokus nach dem nächsten Rendern geht: nach einer Taste im Raster oder einem Wechsel der Ansicht. Der
  // Monatswechsel per Pfeilknopf lässt ihn auf dem Knopf
  const fokusNach = useRef<RefObject<HTMLButtonElement | null> | null>(null);
  const titelRef = useRef<HTMLButtonElement>(null);
  const monatRef = useRef<HTMLButtonElement>(null);
  const titelId = useId();
  const { year, month } = parseIso(fokus) ?? { year: 0, month: 1 };
  const monatsErster = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;

  useEffect(() => {
    tagRef.current?.focus({ preventScroll: true });
  }, [tagRef]);

  useEffect(() => {
    const ziel = fokusNach.current;
    fokusNach.current = null;
    ziel?.current?.focus({ preventScroll: true });
  });

  function blaettern(schritt: number) {
    const neu = addMonths(fokus, schritt);
    const ziel = min && neu < min ? min : max && neu > max ? max : neu;
    // Sperrt sich der Pfeil an der Grenze, verlöre er den Fokus (und Esc das Feld): dann auf den Tag
    const erster = `${ziel.slice(0, 7)}-01`;
    if ((schritt < 0 && min && erster <= min) || (schritt > 0 && max && addMonths(erster, 1) > max)) fokusNach.current = tagRef;
    setFokus(ziel);
  }

  function zeigeTage(neu: string | null) {
    if (neu) setFokus(neu);
    fokusNach.current = neu ? tagRef : titelRef;
    setMonatsJahr(null);
  }

  if (monatsJahr !== null)
    return (
      <MonateAnsicht
        monat={formatMonthValue(year, month)}
        jahr={monatsJahr}
        setJahr={setMonatsJahr}
        min={min}
        max={max}
        monatRef={monatRef}
        waehle={(ym) => zeigeTage(monthJump(fokus, Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), min, max))}
        zurueck={() => zeigeTage(null)}
      />
    );

  return (
    <div className="datumfeld-kalender-inhalt">
      <div className="month-picker-header">
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          aria-label="Vorheriger Monat"
          disabled={Boolean(min && monatsErster <= min)}
          onClick={() => blaettern(-1)}
        >
          <Icon name="chevron-left" size={16} />
        </button>
        <button
          ref={titelRef}
          type="button"
          className="btn btn-ghost btn-sm datumfeld-titel"
          aria-label={`${MONTHS[month - 1]} ${year}, Monat und Jahr wählen`}
          onClick={() => {
            fokusNach.current = monatRef;
            setMonatsJahr(year);
          }}
        >
          {MONTHS[month - 1]} {year}
          <Icon name="chevron-down" size={14} />
        </button>
        {/* Name des Rasters und Ansage beim Blättern: Der Knopf heißt „… wählen“, und in ihm läse kein Screenreader vor */}
        <span id={titelId} className="visually-hidden" aria-live="polite">
          {MONTHS[month - 1]} {year}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          aria-label="Nächster Monat"
          disabled={Boolean(max && addMonths(monatsErster, 1) > max)}
          onClick={() => blaettern(1)}
        >
          <Icon name="chevron-right" size={16} />
        </button>
      </div>
      <TageRaster
        titelId={titelId}
        fokus={fokus}
        wert={wert}
        heute={heute}
        min={min}
        max={max}
        tagRef={tagRef}
        waehle={waehle}
        gehe={(neu) => {
          fokusNach.current = tagRef;
          setFokus(neu);
        }}
      />
    </div>
  );
}

/** Die Wochen des Monats von `fokus`, Montag zuerst; die Pfeiltasten führen über `gehe` zu einem anderen Tag */
function TageRaster({
  titelId,
  fokus,
  wert,
  heute,
  min,
  max,
  tagRef,
  waehle,
  gehe,
}: {
  titelId: string;
  fokus: string;
  wert: string;
  heute: string;
  min?: string;
  max?: string;
  tagRef: RefObject<HTMLButtonElement | null>;
  waehle: (tag: string) => void;
  gehe: (tag: string) => void;
}) {
  const { year, month } = parseIso(fokus) ?? { year: 0, month: 1 };
  return (
    <table className="datumfeld-raster" aria-labelledby={titelId}>
      <thead>
        <tr>
          {WOCHENTAGE.map(([kurz, lang]) => (
            <th key={kurz} scope="col" abbr={lang}>
              {kurz}
            </th>
          ))}
        </tr>
      </thead>
      <tbody
        onKeyDown={(event) => {
          const neu = keyStep(fokus, event.key, event.shiftKey, min, max);
          if (neu === null) return;
          event.preventDefault();
          gehe(neu);
        }}
      >
        {monthWeeks(year, month).map((woche) => (
          <tr key={woche.find(Boolean)}>
            {woche.map((tag, stelle) =>
              tag === null ? (
                <td key={stelle} />
              ) : (
                <td key={tag}>
                  <button
                    ref={tag === fokus ? tagRef : undefined}
                    type="button"
                    className="datumfeld-tag"
                    tabIndex={tag === fokus ? 0 : -1}
                    aria-label={nameDesTags(tag)}
                    aria-pressed={tag === wert}
                    aria-current={tag === heute ? "date" : undefined}
                    disabled={outsideBounds(tag, min, max)}
                    onClick={() => waehle(tag)}
                  >
                    {Number(tag.slice(-2))}
                  </button>
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Sprung zu Monat und Jahr: das Raster der Monatsauswahl (`MonthGrid`) an der Stelle der Tage, der gezeigte Monat gewählt.
 * Esc führt zurück zu den Tagen, vor dem Feld, das sonst den Kalender schlösse, und vor dem cancel-Ereignis des Blatts.
 */
function MonateAnsicht({
  monat,
  jahr,
  setJahr,
  min,
  max,
  monatRef,
  waehle,
  zurueck,
}: {
  monat: string;
  jahr: number;
  setJahr: (jahr: number) => void;
  min?: string;
  max?: string;
  monatRef: RefObject<HTMLButtonElement | null>;
  waehle: (ym: string) => void;
  zurueck: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Monat und Jahr wählen"
      className="datumfeld-kalender-inhalt datumfeld-monate"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        zurueck();
      }}
    >
      <MonthGrid value={monat} viewYear={jahr} min={min?.slice(0, 7)} max={max?.slice(0, 7)} onYearChange={setJahr} onPick={waehle} selectedRef={monatRef} />
    </div>
  );
}
