import { formatQuantity, LINE_DESCRIPTION_MAX, parseQuantity } from "@haben/core";
import type { ArticleOption } from "../../../components/ArticleCombobox.tsx";
import { LineDetailField } from "../../../components/LineDescription.tsx";
import { AddLineButton, ItemNumberField, LineNameField, QuantityUnitField } from "../../../components/LineFields.tsx";
import { bezeichnungFehler, mengeFehler } from "../../../lib/editor-lines.ts";
import { LineHeader, RemoveButton } from "../../../components/LineHeader.tsx";

/*
 * Positionen des freien Lieferscheins (#390): Bezeichnung frei oder aus den Artikeln, Menge, Einheit, Artikelnummer und
 * Beschreibung, ohne Preise. Ein Artikel füllt Bezeichnung, Beschreibung, Einheit und Artikelnummer.
 */

export interface FreieZeile {
  key: string;
  description: string;
  detail: string;
  itemNumber: string;
  quantity: string;
  unit: string;
  /** Gliederung aus der Rechnung, hier nicht änderbar und beim Speichern unverändert */
  heading: string;
  subtotalAfter: boolean;
}

export const freieZeile = (line?: {
  description?: string;
  detail?: string;
  itemNumber?: string;
  quantity: number;
  unit?: string;
  heading?: string;
  subtotalAfter?: boolean;
}): FreieZeile => ({
  key: crypto.randomUUID(),
  description: line?.description ?? "",
  detail: line?.detail ?? "",
  itemNumber: line?.itemNumber ?? "",
  quantity: formatQuantity(line?.quantity ?? 1_000),
  unit: line?.unit || "Stk.",
  heading: line?.heading ?? "",
  subtotalAfter: line?.subtotalAfter ?? false,
});

/** Höchstens so viele Positionen nimmt der Server an (freeDeliveryNoteDraftSchema) */
const MAX_POSITIONEN = 500;

/**
 * Fehler je Position mit den Prüfungen des Rechnungseditors: Bezeichnung und eine Menge über 0; eine Position ohne Menge
 * stünde nicht auf dem Lieferschein
 */
export function freieZeilenFehler(lines: FreieZeile[]) {
  return Object.fromEntries(
    lines.flatMap((line, i) => [
      [`b${i}`, bezeichnungFehler(line.description)],
      [`m${i}`, mengeFehler(line.quantity)],
    ]),
  ) as Record<`b${number}` | `m${number}`, string | null>;
}

/** Was der Entwurf speichert */
export const freieZeilenInput = (lines: FreieZeile[]) =>
  lines.map((line) => ({
    description: line.description.trim(),
    detail: line.detail.trim(),
    itemNumber: line.itemNumber.trim(),
    quantity: parseQuantity(line.quantity) ?? 0,
    unit: line.unit,
    ...(line.heading ? { heading: line.heading } : {}),
    ...(line.subtotalAfter ? { subtotalAfter: true } : {}),
  }));

type Props = {
  lines: FreieZeile[];
  setLines: (update: (prev: FreieZeile[]) => FreieZeile[]) => void;
  units: readonly string[];
  articles: ArticleOption[];
  error: (key: `b${number}` | `m${number}`) => string | undefined;
};

/**
 * Positionen wie im Rechnungseditor, ohne Preise (DESIGN.md, Karte „Positionen“): Linie mit Nummer vorn und Mülleimer am
 * Ende, an der einzigen Position keiner. Die Anordnung der Felder bleibt einfach, bis beide Lieferschein-Entwürfe auf die
 * Bausteine des Rechnungseditors umziehen (#355)
 */
export function FreiePositionen(props: Props) {
  const { lines, setLines } = props;
  const voll = lines.length >= MAX_POSITIONEN;
  return (
    <section className="stack" aria-labelledby="freie-positionen">
      <h2 id="freie-positionen" style={{ margin: 0 }}>
        Positionen
      </h2>
      <div className="positionen delivery-lines">
        {lines.map((line, i) => (
          <FreiePosition key={line.key} {...props} line={line} index={i} />
        ))}
      </div>
      {voll ? (
        <p className="small muted" style={{ margin: 0 }}>
          Höchstens {MAX_POSITIONEN} Positionen.
        </p>
      ) : (
        <div className="actions">
          <AddLineButton id="freie-position-neu" onClick={() => setLines((prev) => [...prev, freieZeile()])} />
        </div>
      )}
    </section>
  );
}

function FreiePosition({ line, index, lines, setLines, units, articles, error }: Props & { line: FreieZeile; index: number }) {
  const nummer = String(index + 1);
  const update = (patch: Partial<FreieZeile>) => setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, ...patch } : l)));
  return (
    <div className="position-row stack" data-line-key={line.key}>
      <LineHeader
        griff={null}
        nummer={nummer}
        pos
        aktionen={
          lines.length > 1 && (
            <div className="line-actions">
              <RemoveButton
                name={`Position ${nummer} entfernen`}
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
          lineNumber={nummer}
          value={line.description}
          error={error(`b${index}`)}
          articles={articles}
          placeholder="etwa Messgerät (Leihgerät)"
          style={{ gridColumn: "1 / -1" }}
          onInput={(description) => update({ description: description.slice(0, LINE_DESCRIPTION_MAX) })}
          onPick={(a) => update({ description: a.description, detail: a.detail, itemNumber: a.number, unit: a.unit || "Stk." })}
        />
        <QuantityUnitField
          lineNumber={nummer}
          quantity={line.quantity}
          unit={line.unit}
          units={units}
          error={error(`m${index}`)}
          onQuantity={(quantity) => update({ quantity })}
          onUnit={(unit) => update({ unit })}
        />
        <ItemNumberField lineNumber={nummer} value={line.itemNumber} onChange={(itemNumber) => update({ itemNumber })} />
        <div className="line-unter-name" style={{ gridColumn: "1 / -1" }}>
          <LineDetailField lineNumber={nummer} value={line.detail} onChange={(detail) => update({ detail })} />
        </div>
      </div>
    </div>
  );
}
