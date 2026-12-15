import type { ReactNode, RefObject } from "react";
import { yearBounds } from "../lib/month-picker.ts";
import { Icon } from "./Icon.tsx";
import { MonthGrid } from "./MonthPicker.tsx";

// Die Raster des Kalenders (`DatumKalender.tsx`) an der Stelle der Tage: Monate und Jahre

/**
 * Sprung zu Monat und Jahr: das Raster der Monatsauswahl (`MonthGrid`) an der Stelle der Tage, der gezeigte Monat gewählt;
 * das Jahr darüber führt zum Raster der Jahre.
 */
export function MonateAnsicht({
  monat,
  jahr,
  setJahr,
  min,
  max,
  monatRef,
  jahrRef,
  jahre,
  waehle,
  zurueck,
}: {
  monat: string;
  jahr: number;
  setJahr: (jahr: number) => void;
  min?: string;
  max?: string;
  monatRef: RefObject<HTMLButtonElement | null>;
  jahrRef: RefObject<HTMLButtonElement | null>;
  jahre: () => void;
  waehle: (ym: string) => void;
  zurueck: () => void;
}) {
  return (
    <RasterGruppe name="Monat und Jahr wählen" className="datumfeld-monate" zurueck={zurueck}>
      <MonthGrid
        value={monat}
        viewYear={jahr}
        min={min?.slice(0, 7)}
        max={max?.slice(0, 7)}
        onYearChange={setJahr}
        onPick={waehle}
        selectedRef={monatRef}
        onYearClick={jahre}
        yearRef={jahrRef}
      />
    </RasterGruppe>
  );
}

/**
 * Zwölf Jahre ab `start` zwischen zwei Pfeilen, die um zwölf blättern, das Jahr der Monate gewählt; Jahre außerhalb von
 * `min` und `max` gesperrt. `jahreRef` hängt am gewählten Jahr, sonst am ersten wählbaren der Seite: Dorthin geht der
 * Fokus beim Öffnen und, wenn sich ein Pfeil an der Grenze sperrt.
 */
export function JahreAnsicht({
  start,
  jahr,
  min,
  max,
  setStart,
  waehle,
  zurueck,
  jahreRef,
  fokusNach,
}: {
  start: number;
  jahr: number;
  min?: string;
  max?: string;
  setStart: (start: number) => void;
  waehle: (jahr: number) => void;
  zurueck: (jahr: number) => void;
  jahreRef: RefObject<HTMLButtonElement | null>;
  fokusNach: RefObject<RefObject<HTMLButtonElement | null> | null>;
}) {
  const { minYear, maxYear } = yearBounds(min?.slice(0, 7), max?.slice(0, 7));
  const gesperrt = (j: number) => j < Math.max(1, minYear ?? 1) || (maxYear !== undefined && j > maxYear);
  const jahre = Array.from({ length: 12 }, (_, stelle) => start + stelle);
  const ziel = jahre.includes(jahr) && !gesperrt(jahr) ? jahr : jahre.find((j) => !gesperrt(j));
  const zurueckGesperrt = (s: number) => gesperrt(s - 1);
  const weiterGesperrt = (s: number) => gesperrt(s + 12);

  function blaettern(schritt: number) {
    const neu = start + schritt;
    if (schritt < 0 ? zurueckGesperrt(neu) : weiterGesperrt(neu)) fokusNach.current = jahreRef;
    setStart(neu);
  }

  return (
    <RasterGruppe name="Jahr wählen" className="datumfeld-monate" zurueck={() => zurueck(jahr)}>
      <div className="month-picker-header">
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          aria-label="Vorherige Jahre"
          disabled={zurueckGesperrt(start)}
          onClick={() => blaettern(-12)}
        >
          <Icon name="chevron-left" size={16} />
        </button>
        <span className="month-picker-year">
          {start}–{start + 11}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          aria-label="Nächste Jahre"
          disabled={weiterGesperrt(start)}
          onClick={() => blaettern(12)}
        >
          <Icon name="chevron-right" size={16} />
        </button>
      </div>
      <div className="month-picker-grid">
        {jahre.map((j) => (
          <button
            key={j}
            ref={j === ziel ? jahreRef : undefined}
            type="button"
            className={j === jahr ? "month-picker-cell active" : "month-picker-cell"}
            aria-pressed={j === jahr}
            disabled={gesperrt(j)}
            onClick={() => waehle(j)}
          >
            {j}
          </button>
        ))}
      </div>
    </RasterGruppe>
  );
}

/** Raster an der Stelle der Tage: Esc führt eine Stufe zurück, vor dem Feld, das sonst den Kalender schlösse, und vor dem cancel-Ereignis des Blatts */
function RasterGruppe({ name, className, zurueck, children }: { name: string; className: string; zurueck: () => void; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={name}
      className={`datumfeld-kalender-inhalt ${className}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        zurueck();
      }}
    >
      {children}
    </div>
  );
}
