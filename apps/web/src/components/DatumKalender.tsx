import { germanDay, MONTHS } from "@haben/core";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { addMonths, initialDay, keyStep, monthWeeks, outsideBounds, parseIso } from "../lib/date-input.ts";
import { Icon } from "./Icon.tsx";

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
 * sonst heute, in die Grenzen gerückt. Tasten nach `keyStep`; Enter und Leertaste wählen über den Knopf selbst.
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
  // Nur nach einer Taste im Raster wandert der Fokus mit; der Monatswechsel per Knopf lässt ihn auf dem Knopf
  const fokusFolgt = useRef(false);
  const titelId = useId();
  const { year, month } = parseIso(fokus) ?? { year: 0, month: 1 };
  const monatsErster = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;

  useEffect(() => {
    tagRef.current?.focus({ preventScroll: true });
  }, [tagRef]);

  useEffect(() => {
    if (!fokusFolgt.current) return;
    fokusFolgt.current = false;
    tagRef.current?.focus({ preventScroll: true });
  });

  function blaettern(schritt: number) {
    const neu = addMonths(fokus, schritt);
    setFokus(min && neu < min ? min : max && neu > max ? max : neu);
  }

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
        <span id={titelId} className="month-picker-year" aria-live="polite">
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
            fokusFolgt.current = true;
            setFokus(neu);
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
    </div>
  );
}
