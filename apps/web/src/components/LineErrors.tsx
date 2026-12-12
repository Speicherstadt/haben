import { POSITIONS_FELDER, type PositionsFeld } from "../lib/editor-lines.ts";

// Fehler je Feld einer Position im Rechnungseditor und in der wiederkehrenden Rechnung (#1277)

/** Fehler eines Felds der Position, zu sehen erst nach dem ersten Druck auf den Knopf (useSubmitCheck) */
export type LineMessage = (feld: PositionsFeld) => string | undefined;

const meldungsId = (key: number, feld: PositionsFeld) => `pos-fehler-${key}-${feld}`;

/**
 * aria-Attribute einer Zelle: Die Zellen stehen ohne `Field` (DESIGN.md, Felder), tragen bei ihrem Fehler also selbst
 * `aria-invalid` und zeigen per `aria-describedby` auf ihre Meldung (DESIGN.md, Gesperrte Knöpfe). `markiert` färbt die
 * Zelle schon vor der Meldung, im Rechnungseditor, sobald die Position verlassen wurde. `hinweisId` hängt einen Hinweis an,
 * der kein Fehler ist (`ZeroHint`).
 */
export function cellAttributes(meldung: LineMessage, key: number, feld: PositionsFeld, markiert = false, hinweisId?: string) {
  const text = meldung(feld);
  const beschrieben = [text ? meldungsId(key, feld) : undefined, hinweisId].filter(Boolean).join(" ");
  return { "aria-invalid": text !== undefined || markiert ? true : undefined, "aria-describedby": beschrieben || undefined };
}

/** Id des Hinweises unter einer Position zu 0,00 €; der Einzelpreis verweist per `hinweisId` darauf */
export const zeroHintId = (key: number) => `pos-null-${key}`;

/** Hinweis unter einer Position zu 0,00 € (#2430, `nullPosition`), gestaltet wie der zum ausgeblendeten Preis */
export function ZeroHint({ lineKey }: { lineKey: number }) {
  return (
    <p id={zeroHintId(lineKey)} className="line-note small muted">
      Position zu 0,00 €: So steht sie auf dem Beleg. Fehlt der Preis, trag ihn ein.
    </p>
  );
}

/**
 * In der wiederkehrenden Rechnung: die Meldungen der Position untereinander unter der Zeile, in der Reihenfolge der Zellen. Unter einer Zelle wären sie am
 * Desktop in der schmalen Spalte umgebrochen und schöben die Zeile auseinander; jede nennt deshalb ihr Feld.
 */
export function LineMessages({ meldung, lineKey }: { meldung: LineMessage; lineKey: number }) {
  const texte = POSITIONS_FELDER.flatMap((feld) => {
    const text = meldung(feld);
    return text ? [{ feld, text }] : [];
  });
  if (texte.length === 0) return null;
  return (
    <div className="line-errors">
      {texte.map(({ feld, text }) => (
        <span key={feld} id={meldungsId(lineKey, feld)} className="field-error">
          {text}
        </span>
      ))}
    </div>
  );
}
