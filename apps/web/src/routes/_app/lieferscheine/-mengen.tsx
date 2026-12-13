import { formatQuantity, LINE_DETAIL_MAX, overDeliveries } from "@haben/core";
import { Fragment, useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { FormattedTextarea } from "../../../components/FormattedTextarea.tsx";
import { Icon } from "../../../components/Icon.tsx";
import type { getDeliveryNoteDetail } from "../../../server/functions/delivery-notes.ts";

/* Mengen je Position des Lieferscheinentwurfs (#2479) mit Zusatztext (#2433) und dem Hinweis bei Übermenge */

export type Line = Awaited<ReturnType<typeof getDeliveryNoteDetail>>["lines"][number];

/** Mengen je Position der Auftragsbestätigung: bestellt, schon festgeschrieben geliefert und diese Lieferung */
export function QuantityTable({
  lines,
  quantities,
  setQuantities,
  addedDetails,
  setAddedDetails,
  error: errorAt,
  detailError,
}: {
  lines: Line[];
  quantities: string[];
  setQuantities: (quantities: string[]) => void;
  /** Text, der an den Positionstext angehängt wird, etwa Seriennummern */
  addedDetails: string[];
  setAddedDetails: (addedDetails: string[]) => void;
  error: (index: number) => string | undefined;
  detailError: (index: number) => string | undefined;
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
          const error = errorAt(i);
          return (
            <Fragment key={line.position}>
              <tr>
                <th scope="row" style={{ textAlign: "left" }}>
                  {line.position}. {line.description}
                </th>
                <td className="num" data-label="Bestellt">
                  {quantityWithUnit(line.ordered!, line.unit)}
                </td>
                <td className="num" data-label="Geliefert">
                  {quantityWithUnit(line.delivered!, line.unit)}
                </td>
                <td className="num" data-label="Diese Lieferung">
                  <input
                    inputMode="decimal"
                    size={8}
                    aria-label={`Diese Lieferung Position ${line.position}`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `menge-${i}-fehler` : undefined}
                    value={quantities[i]}
                    onChange={(e) => setQuantities(quantities.map((quantity, j) => (j === i ? e.target.value : quantity)))}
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
                    value={addedDetails[i] ?? ""}
                    onChange={(value) => setAddedDetails(addedDetails.map((detail, j) => (j === i ? value : detail)))}
                    error={detailError(i)}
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
const addedDetailMax = (line: Line) => LINE_DETAIL_MAX - (line.baseDetail ? line.baseDetail.length + 1 : 0);

export function addedDetailError(line: Line, value: string): string | null {
  return value.trim().length > addedDetailMax(line) ? `Mit dem Text der Position höchstens ${addedDetailMax(line)} Zeichen.` : null;
}

/**
 * Zusatztext einer Position, etwa Seriennummern (#2433): mehrzeilig wie der Text zur Position im Rechnungseditor, die
 * Zeilen bleiben erhalten. Leer erst auf Klick, damit acht Positionen nicht acht leere Felder bedeuten.
 */
function AddedDetail({ line, value, onChange, error }: { line: Line; value: string; onChange: (value: string) => void; error: string | undefined }) {
  const [open, setOpen] = useState(value !== "");
  if (!open && !error) {
    return (
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)} aria-label={`Zusatztext zu Position ${line.position}`}>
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
          maxLength={addedDetailMax(line)}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** Menge mit Einheit, durch ein geschütztes Leerzeichen zusammengehalten */
export const quantityWithUnit = (quantity: number, unit: string) => `${formatQuantity(quantity)}\u00a0${unit}`;

/** Positionen, die mehr liefern als offen ist, mit ihrer Restmenge */
export function overDeliveredLines(lines: Line[], quantities: (number | null)[]) {
  return overDeliveries(lines.map((line, i) => ({ ...line, ordered: line.ordered!, delivered: line.delivered!, quantity: quantities[i] ?? 0 }))).map(
    (over) => ({
      ...over,
      unit: lines.find((line) => line.position === over.position)!.unit,
    }),
  );
}

/**
 * Hinweis, keine Sperre (#1572): mehr als offen geht, etwa ein Ersatzteil mehr. Die Live-Region steht immer da, damit
 * Screenreader den Hinweis ansagen, sobald er erscheint (WCAG 4.1.3).
 */
export function OverDeliveryNotice({ lines, quantities }: { lines: Line[]; quantities: (number | null)[] }) {
  const over = overDeliveredLines(lines, quantities);
  return (
    <div role="status">
      {over.length > 0 && (
        <div className="banner banner-info">
          <Icon name="info" />
          <div>
            Mehr als offen, Festschreiben geht trotzdem:
            <ul className="banner-list">
              {over.map((line) => (
                <li key={line.position}>
                  Position {line.position} liefert {quantityWithUnit(line.quantity, line.unit)}, offen sind {quantityWithUnit(line.remainder, line.unit)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
