import type { ReactNode } from "react";
import { Erklaerung } from "./Erklaerung.tsx";

/** Zeilen im Panel eines Bankumsatzes: Name links, Wert rechts; leere Werte entfallen */
export function FactRows({ rows }: { rows: readonly (readonly [label: string, value: ReactNode])[] }) {
  return (
    <dl className="fact-list">
      {rows.map(
        ([label, value]) =>
          value && (
            <div key={label} className="fact-row">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

/**
 * Vorschlag zu einem Bankumsatz in denselben Zeilen wie die Angaben darüber. Warum er passt und was die Buchung bewirkt,
 * steht hinter dem Fragezeichen.
 */
export function MatchSummary({
  label,
  title,
  rows = [],
  reasons,
  note,
}: {
  label: string;
  title: ReactNode;
  rows?: readonly (readonly [label: string, value: ReactNode])[];
  reasons: readonly string[];
  note?: ReactNode;
}) {
  return (
    <>
      <dl className="fact-list">
        <div className="fact-row fact-row-match">
          <dt>
            {label}
            <Erklaerung name={`Erklärung zu ${label}`}>
              {reasons.join(" · ")}
              {note && <span className="match-note">{note}</span>}
            </Erklaerung>
          </dt>
          <dd>{title}</dd>
        </div>
      </dl>
      <FactRows rows={rows} />
    </>
  );
}
