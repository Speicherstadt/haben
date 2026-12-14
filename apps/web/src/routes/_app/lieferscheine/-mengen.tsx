import { formatQuantityWithUnit, LINE_DETAIL_MAX, overDeliveries } from "@haben/core";
import { Fragment, useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { FormattedTextarea } from "../../../components/FormattedTextarea.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { AddDescription } from "../../../components/LineDescription.tsx";
import type { getDeliveryNoteDetail } from "../../../server/functions/delivery-notes.ts";

/* Mengen je Position des Lieferscheinentwurfs (#2479) mit „Beschreibung ergänzen“ (#2433) und dem Hinweis bei Übermenge */

export type Line = Awaited<ReturnType<typeof getDeliveryNoteDetail>>["lines"][number];

/** Mengen je Position der Auftragsbestätigung: bestellt, schon festgeschrieben geliefert und diese Lieferung */
export function MengenTabelle({
  lines,
  mengen,
  setMengen,
  zusatz,
  setZusatz,
  error: fehlerAn,
  zusatzError,
}: {
  lines: Line[];
  mengen: string[];
  setMengen: (mengen: string[]) => void;
  /** Ergänzung der Beschreibung je Position, etwa Seriennummern */
  zusatz: string[];
  setZusatz: (zusatz: string[]) => void;
  error: (index: number) => string | undefined;
  zusatzError: (index: number) => string | undefined;
}) {
  return (
    <table className="report-table stack-table delivery-lines" aria-label="Mengen je Position">
      <thead>
        <tr>
          <th scope="col" style={{ textAlign: "left" }}>
            Position
          </th>
          <th scope="col" className="num">
            Bestellt
          </th>
          <th scope="col" className="num">
            Geliefert
          </th>
          <th scope="col" className="num">
            Diese Lieferung
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, i) => {
          const error = fehlerAn(i);
          return (
            <Fragment key={line.position}>
              <tr>
                <th scope="row" style={{ textAlign: "left" }}>
                  {line.position}. {line.description}
                </th>
                <td className="num" data-label="Bestellt">
                  {formatQuantityWithUnit(line.ordered!, line.unit)}
                </td>
                <td className="num" data-label="Geliefert">
                  {formatQuantityWithUnit(line.delivered!, line.unit)}
                </td>
                <td className="num" data-label="Diese Lieferung">
                  <input
                    inputMode="decimal"
                    size={8}
                    aria-label={`Diese Lieferung Position ${line.position}`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `menge-${i}-fehler` : undefined}
                    value={mengen[i]}
                    onChange={(e) => setMengen(mengen.map((m, j) => (j === i ? e.target.value : m)))}
                  />
                  {error && (
                    <span id={`menge-${i}-fehler`} className="field-error">
                      {error}
                    </span>
                  )}
                </td>
              </tr>
              <tr className="zeilen-meldungen">
                <td colSpan={4}>
                  <AddedDetail
                    line={line}
                    value={zusatz[i] ?? ""}
                    onChange={(value) => setZusatz(zusatz.map((z, j) => (j === i ? value : z)))}
                    error={zusatzError(i)}
                  />
                </td>
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** Höchstlänge der Ergänzung: Beschreibung der Position, Zeilenumbruch und Ergänzung zusammen höchstens LINE_DETAIL_MAX (#2433) */
const zusatzMax = (line: Line) => LINE_DETAIL_MAX - (line.baseDetail ? line.baseDetail.length + 1 : 0);

export function zusatzFehler(line: Line, value: string): string | null {
  return value.trim().length > zusatzMax(line) ? `Mit der Beschreibung aus der Auftragsbestätigung höchstens ${zusatzMax(line)} Zeichen.` : null;
}

/**
 * Beschreibung ergänzen wie im Rechnungseditor (#2433, `LineDescription`): etwa Seriennummern, in einer neuen Zeile unter der
 * Beschreibung aus der Bestätigung, die fest bleibt. Leer erst auf Klick, damit acht Positionen nicht acht leere Felder bedeuten.
 */
function AddedDetail({ line, value, onChange, error }: { line: Line; value: string; onChange: (value: string) => void; error: string | undefined }) {
  const [open, setOpen] = useState(value !== "");
  if (!open && !error)
    return (
      <div className="line-add">
        <AddDescription nummer={String(line.position)} onClick={() => setOpen(true)} />
      </div>
    );
  return (
    <Field
      label={`Beschreibung zu Position ${line.position} (optional)`}
      hint={line.baseDetail ? "Steht in einer neuen Zeile unter der Beschreibung aus der Auftragsbestätigung." : undefined}
      error={error}
    >
      {(control) => (
        <FormattedTextarea
          {...control}
          className="line-detail"
          autoFocus={value === ""}
          rows={Math.min(6, Math.max(2, value.split("\n").length))}
          placeholder="etwa Seriennummern, Charge"
          value={value}
          maxLength={zusatzMax(line)}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** Positionen, die mehr liefern als offen ist, mit ihrer Restmenge */
export function mehrAlsOffen(lines: Line[], mengen: (number | null)[]) {
  return overDeliveries(lines.map((line, i) => ({ ...line, ordered: line.ordered!, delivered: line.delivered!, quantity: mengen[i] ?? 0 }))).map((m) => ({
    ...m,
    unit: lines.find((line) => line.position === m.position)!.unit,
  }));
}

/**
 * Hinweis, keine Sperre (#1572): mehr als offen geht, etwa ein Ersatzteil mehr. Die Live-Region steht immer da, damit
 * Screenreader den Hinweis ansagen, sobald er erscheint (WCAG 4.1.3).
 */
export function MehrAlsOffen({ lines, mengen }: { lines: Line[]; mengen: (number | null)[] }) {
  const mehr = mehrAlsOffen(lines, mengen);
  return (
    <div role="status">
      {mehr.length > 0 && (
        <div className="banner banner-info">
          <Icon name="info" />
          <div>
            Mehr als offen, Festschreiben geht trotzdem:
            <ul className="banner-list">
              {mehr.map((m) => (
                <li key={m.position}>
                  Position {m.position} liefert {formatQuantityWithUnit(m.quantity, m.unit)}, offen sind {formatQuantityWithUnit(m.remainder, m.unit)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
