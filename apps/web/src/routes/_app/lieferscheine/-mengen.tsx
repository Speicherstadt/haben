import { formatQuantity, LINE_DETAIL_MAX, overDeliveries } from "@haben/core";
import { Fragment, useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { FormattedTextarea } from "../../../components/FormattedTextarea.tsx";
import { Icon } from "../../../components/Icon.tsx";
import type { getDeliveryNoteDetail } from "../../../server/functions/delivery-notes.ts";

/* Mengen je Position des Lieferscheinentwurfs (#2479) mit Zusatztext (#2433) und dem Hinweis bei Übermenge */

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
  /** Text, der an den Positionstext angehängt wird, etwa Seriennummern */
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
                  {mengeMitEinheit(line.ordered!, line.unit)}
                </td>
                <td className="num" data-label="Geliefert">
                  {mengeMitEinheit(line.delivered!, line.unit)}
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
                  <Zusatztext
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

/** Höchstlänge des Zusatztexts: Positionstext, Zeilenumbruch und Zusatz zusammen höchstens LINE_DETAIL_MAX (#2433) */
const zusatzMax = (line: Line) => LINE_DETAIL_MAX - (line.baseDetail ? line.baseDetail.length + 1 : 0);

export function zusatzFehler(line: Line, value: string): string | null {
  return value.trim().length > zusatzMax(line) ? `Mit dem Text der Position höchstens ${zusatzMax(line)} Zeichen.` : null;
}

/**
 * Zusatztext einer Position, etwa Seriennummern (#2433): mehrzeilig wie der Text zur Position im Rechnungseditor, die
 * Zeilen bleiben erhalten. Leer erst auf Klick, damit acht Positionen nicht acht leere Felder bedeuten.
 */
function Zusatztext({ line, value, onChange, error }: { line: Line; value: string; onChange: (value: string) => void; error: string | undefined }) {
  const [offen, setOffen] = useState(value !== "");
  if (!offen && !error) {
    return (
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOffen(true)} aria-label={`Zusatztext zu Position ${line.position}`}>
        + Zusatztext
      </button>
    );
  }
  return (
    <Field label={`Zusatztext zu Position ${line.position} (optional)`} hint="Steht in einer neuen Zeile unter dem Text der Position" error={error}>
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

/** Menge mit Einheit, durch ein geschütztes Leerzeichen zusammengehalten */
export const mengeMitEinheit = (menge: number, einheit: string) => `${formatQuantity(menge)}\u00a0${einheit}`;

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
                  Position {m.position} liefert {mengeMitEinheit(m.quantity, m.unit)}, offen sind {mengeMitEinheit(m.remainder, m.unit)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
