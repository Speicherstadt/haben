import {
  computeInvoiceTotals,
  deliveryRemainder,
  formatCurrency,
  formatQuantity,
  formatQuantityWithUnit,
  LINE_QUANTITY_MAX,
  overDeliveries,
  parseQuantity,
} from "@haben/core";
import { useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { FixedValue } from "../../../components/FixedValue.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { EINZEILIG_AB, usePositionenBreite } from "../../../components/InvoiceEditorLines.tsx";
import { LineHeader } from "../../../components/LineHeader.tsx";
import type { NewConfirmation } from "./neu.tsx";

/* Positionen und Teilmengen der Auftragsbestätigung aus einem Angebot (#3182) */

type Quote = NonNullable<NewConfirmation["quote"]>;

/** Vorschlag je Position: was noch nicht bestätigt ist. Ist alles bestätigt, eine neue Fassung mit den Mengen des Angebots */
function proposed(quote: Quote): string[] {
  const rest = quote.lines.map((line) => deliveryRemainder(line.quantity, line.confirmed));
  const nothingLeft = rest.every((quantity) => quantity === 0);
  return quote.lines.map((line, i) => formatQuantity(nothingLeft ? line.quantity : rest[i]!));
}

/** Menge aus dem Feld; leer = 0 (nicht bestätigen), null = unlesbar oder zu groß */
function quantityOf(input: string): number | null {
  const quantity = input.trim() === "" ? 0 : parseQuantity(input);
  return quantity !== null && quantity <= LINE_QUANTITY_MAX ? quantity : null;
}

function lineError(line: Quote["lines"][number], quantity: number | null): string | null {
  if (quantity === null) return "Menge wie 5 oder 0,5 eingeben.";
  if (line.fixedDiscount && quantity !== 0 && quantity !== line.quantity) return "Fester Rabatt: nur mit der ganzen Menge oder mit 0.";
  return null;
}

/** Eingaben und was aus ihnen folgt; ohne Angebot leer */
export function useQuoteSelection(quote: NewConfirmation["quote"]) {
  const [quantities, setQuantities] = useState(() => (quote ? proposed(quote) : []));
  const [orderNumber, setOrderNumber] = useState(quote?.buyerOrderReference ?? "");
  const lines = quote?.lines ?? [];
  const parsed = quantities.map(quantityOf);
  const chosen = lines.flatMap((line, i) => (parsed[i] ? [{ ...line, quantity: parsed[i]! }] : []));
  const partial = lines.some((line, i) => parsed[i] !== line.quantity);
  // Am ersten Feld, was die ganze Auswahl betrifft
  const whole = () => {
    if (parsed.every((quantity) => quantity === 0)) return "Mindestens eine Position mit Menge über 0 eintragen.";
    return partial && quote?.discount?.kind === "betrag" ? "Fester Gesamtrabatt: nur mit allen Positionen und Mengen." : null;
  };
  const errors = Object.fromEntries(lines.map((line, i) => [`q${i}`, lineError(line, parsed[i]!) ?? (i === 0 ? whole() : null)]));
  return {
    quantities,
    setQuantities,
    orderNumber,
    setOrderNumber,
    parsed,
    chosen,
    errors,
    partial,
    gross: quote ? computeInvoiceTotals(chosen, quote.priceMode, quote.discount).gross : 0,
    input: () => ({ lines: chosen.map((line) => ({ position: line.quotePosition, quantity: line.quantity })), buyerOrderReference: orderNumber }),
  };
}

export type QuoteSelection = ReturnType<typeof useQuoteSelection>;

/** Je angenommener Position die Menge des Angebots, die schon bestätigte und die dieser Bestätigung */
export function QuotePositions({ quote, selection, error }: { quote: Quote; selection: QuoteSelection; error: (key: string) => string | undefined }) {
  const frame = usePositionenBreite(EINZEILIG_AB);
  const { quantities, setQuantities } = selection;
  return (
    <section className="card" aria-labelledby="auswahl">
      <h2 id="auswahl">Angenommene Positionen</h2>
      <p className="hint">Mit Menge 0 kommt eine Position nicht auf die Bestätigung. Der Einzelpreis bleibt.</p>
      {quote.discount?.kind === "betrag" && (
        <p className="hint">Das Angebot hat einen festen Gesamtrabatt: Es lässt sich nur mit allen Positionen und Mengen bestätigen.</p>
      )}
      <div className="positionen-beleg-rahmen positionen-bestaetigt" ref={frame.ref} data-breite={frame.step} role="list" aria-label="Mengen je Position">
        {quote.lines.map((line, i) => (
          <div key={line.quotePosition} className="line-row" role="listitem">
            <LineHeader griff={null} nummer={String(line.quotePosition)} pos />
            <div className="line-main line-cell">
              <span className="line-cell-label">Bezeichnung</span>
              <span className="line-fest-name">{line.description}</span>
              <span className="small muted">
                {formatCurrency(line.unitPrice, quote.currency)} je {line.unit}
              </span>
            </div>
            <div className="line-zahlen-lieferung">
              <FixedValue label="Angeboten" quantity={line.quantity} unit={line.unit} />
              <FixedValue label="Bestätigt" quantity={line.confirmed} unit={line.unit} />
              <Field className="line-cell" label="Diese Bestätigung" error={error(`q${i}`)}>
                {(control) => (
                  <span className="feld-mit-einheit">
                    <input
                      {...control}
                      className="num"
                      inputMode="decimal"
                      aria-label={`Diese Bestätigung Position ${line.quotePosition} in ${line.unit}`}
                      value={quantities[i]}
                      onChange={(e) => setQuantities(quantities.map((q, j) => (j === i ? e.target.value : q)))}
                    />
                    <span aria-hidden="true">{line.unit}</span>
                  </span>
                )}
              </Field>
            </div>
          </div>
        ))}
      </div>
      <MoreThanQuoted quote={quote} selection={selection} />
      <OtherVariant quote={quote} selection={selection} />
      <p>
        <strong>{formatCurrency(selection.gross, quote.currency)} brutto</strong>
      </p>
    </section>
  );
}

/** Haupt- und Alternativposition zählen beim Abrechnen zusammen, das zeigt „Bestätigt“ je Position nicht */
function OtherVariant({ quote, selection }: { quote: Quote; selection: QuoteSelection }) {
  const lines = quote.lines.filter((line, i) => line.otherVariant && (selection.parsed[i] ?? 0) > 0);
  if (lines.length === 0) return null;
  return (
    <div className="banner banner-info">
      <Icon name="info" />
      <div>
        Zu {lines.map((line) => `Position ${line.quotePosition}`).join(", ")} ist schon eine andere Variante bestätigt. Von Bestätigungen, die zusammen mehr als
        das Angebot umfassen, lässt sich nur eine abrechnen.
      </div>
    </div>
  );
}

/** Hinweis, keine Sperre (#1572). Die Live-Region steht immer da, damit Screenreader ihn ansagen (WCAG 4.1.3) */
function MoreThanQuoted({ quote, selection }: { quote: Quote; selection: QuoteSelection }) {
  const over = overDeliveries(
    quote.lines.map((line, i) => ({ position: line.quotePosition, ordered: line.quantity, delivered: line.confirmed, quantity: selection.parsed[i] ?? 0 })),
  );
  const unit = (position: number) => quote.lines.find((line) => line.quotePosition === position)!.unit;
  return (
    <div role="status">
      {over.length > 0 && (
        <div className="banner banner-info">
          <Icon name="info" />
          <div>
            Mehr als im Angebot offen, Festschreiben geht trotzdem. Von Bestätigungen, die zusammen mehr als das Angebot umfassen, lässt sich nur eine
            abrechnen.
            <ul className="banner-list">
              {over.map((line) => (
                <li key={line.position}>
                  Position {line.position} bestätigt {formatQuantityWithUnit(line.quantity, unit(line.position))}, offen sind{" "}
                  {formatQuantityWithUnit(line.remainder, unit(line.position))}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {selection.partial && quote.planOnlyComplete && <p className="hint">Der Zahlungsplan hat feste Beträge: Auf eine Teilmenge druckt Haben ihn nicht.</p>}
    </div>
  );
}
