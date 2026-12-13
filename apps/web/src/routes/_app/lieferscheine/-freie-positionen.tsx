import { formatQuantity, LINE_DESCRIPTION_MAX, parseQuantity } from "@haben/core";
import type { ArticleOption } from "../../../components/ArticleCombobox.tsx";
import { LineDetailField } from "../../../components/LineDescription.tsx";
import { AddLineButton, ItemNumberField, LineNameField, QuantityUnitField } from "../../../components/LineFields.tsx";
import { LineHeader, RemoveButton } from "../../../components/LineHeader.tsx";

/*
 * Positionen des freien Lieferscheins (#390): Bezeichnung frei oder aus den Artikeln, Menge, Einheit, Artikelnummer und
 * Beschreibung, ohne Preise. Ein Artikel füllt Bezeichnung, Beschreibung, Einheit und Artikelnummer.
 */

export interface FreeLine {
  key: string;
  description: string;
  detail: string;
  itemNumber: string;
  quantity: string;
  unit: string;
}

export const freeLine = (line?: { description?: string; detail?: string; itemNumber?: string; quantity: number; unit?: string }): FreeLine => ({
  key: crypto.randomUUID(),
  description: line?.description ?? "",
  detail: line?.detail ?? "",
  itemNumber: line?.itemNumber ?? "",
  quantity: formatQuantity(line?.quantity ?? 1_000),
  unit: line?.unit || "Stk.",
});

/** Höchstens so viele Positionen nimmt der Server an (freeDeliveryNoteDraftSchema) */
const MAX_LINES = 500;

/**
 * Fehler je Position: Bezeichnung und eine Menge über 0; eine Position ohne Menge stünde nicht auf dem Lieferschein. Ohne
 * Beispiel wie im Rechnungseditor: Die Menge steht schon im Feld
 */
export function freeLineErrors(lines: FreeLine[]) {
  return Object.fromEntries(
    lines.flatMap((line, i) => [
      [`b${i}`, line.description.trim() ? null : "Trag ein, was geliefert wird."],
      [`m${i}`, (parseQuantity(line.quantity) ?? 0) > 0 ? null : "Menge muss eine Zahl über 0 sein."],
    ]),
  ) as Record<`b${number}` | `m${number}`, string | null>;
}

/** Was der Entwurf speichert */
export const freeLinesInput = (lines: FreeLine[]) =>
  lines.map((line) => ({
    description: line.description.trim(),
    detail: line.detail.trim(),
    itemNumber: line.itemNumber.trim(),
    quantity: parseQuantity(line.quantity) ?? 0,
    unit: line.unit,
  }));

type Props = {
  lines: FreeLine[];
  setLines: (update: (prev: FreeLine[]) => FreeLine[]) => void;
  units: readonly string[];
  articles: ArticleOption[];
  error: (key: `b${number}` | `m${number}`) => string | undefined;
};

/**
 * Positionen wie im Rechnungseditor, ohne Preise (DESIGN.md, Karte „Positionen“): Linie mit Nummer vorn und Mülleimer am
 * Ende, an der einzigen Position keiner. Die Anordnung der Felder bleibt einfach, bis beide Lieferschein-Entwürfe auf die
 * Bausteine des Rechnungseditors umziehen (#355)
 */
export function FreeLines(props: Props) {
  const { lines, setLines } = props;
  const full = lines.length >= MAX_LINES;
  return (
    <section className="stack" aria-labelledby="freie-positionen">
      <h2 id="freie-positionen" style={{ margin: 0 }}>
        Positionen
      </h2>
      <div className="positionen delivery-lines">
        {lines.map((line, i) => (
          <FreeLineRow key={line.key} {...props} line={line} index={i} />
        ))}
      </div>
      {full ? (
        <p className="small muted" style={{ margin: 0 }}>
          Höchstens {MAX_LINES} Positionen.
        </p>
      ) : (
        <div className="actions">
          <AddLineButton id="freie-position-neu" onClick={() => setLines((prev) => [...prev, freeLine()])} />
        </div>
      )}
    </section>
  );
}

function FreeLineRow({ line, index, lines, setLines, units, articles, error }: Props & { line: FreeLine; index: number }) {
  const lineNumber = String(index + 1);
  const update = (patch: Partial<FreeLine>) => setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, ...patch } : l)));
  return (
    <div className="position-row stack" data-line-key={line.key}>
      <LineHeader
        griff={null}
        nummer={lineNumber}
        pos
        aktionen={
          lines.length > 1 && (
            <div className="line-actions">
              <RemoveButton
                name={`Position ${lineNumber} entfernen`}
                tip="Position entfernen"
                onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                // Bleibt nur eine Position, hat sie keinen Mülleimer mehr; dann nimmt „Position hinzufügen“ den Fokus
                danach={lines.length === 2 ? () => document.getElementById("freie-position-neu") : undefined}
              />
            </div>
          )
        }
      />
      <div className="form-grid">
        <LineNameField
          lineNumber={lineNumber}
          value={line.description}
          error={error(`b${index}`)}
          articles={articles}
          placeholder="etwa Messgerät (Leihgerät)"
          style={{ gridColumn: "1 / -1" }}
          onInput={(description) => update({ description: description.slice(0, LINE_DESCRIPTION_MAX) })}
          onPick={(article) => update({ description: article.description, detail: article.detail, itemNumber: article.number, unit: article.unit || "Stk." })}
        />
        <QuantityUnitField
          lineNumber={lineNumber}
          quantity={line.quantity}
          unit={line.unit}
          units={units}
          error={error(`m${index}`)}
          onQuantity={(quantity) => update({ quantity })}
          onUnit={(unit) => update({ unit })}
        />
        <ItemNumberField lineNumber={lineNumber} value={line.itemNumber} onChange={(itemNumber) => update({ itemNumber })} />
        <div className="line-unter-name" style={{ gridColumn: "1 / -1" }}>
          <LineDetailField lineNumber={lineNumber} value={line.detail} onChange={(detail) => update({ detail })} />
        </div>
      </div>
    </div>
  );
}
