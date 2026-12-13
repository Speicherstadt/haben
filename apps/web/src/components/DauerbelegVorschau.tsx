import { dauerbelegText, formatEuro } from "@haben/core";
import { formatDate } from "../lib/format.ts";
import type { DauerbelegState } from "./DauerbelegTeile.tsx";

/**
 * Was der Lauf zum nächsten Termin anlegt, mit ersetzten Platzhaltern (#2855), und die Termine danach; wie „Nächste
 * Rechnung“ der Serie (RecurringPreview) in der Spalte neben dem Formular. Die Notiz ohne die Zeilen, die der Lauf davorsetzt.
 */
export function DauerbelegVorschau({ v, gross, termine }: { v: DauerbelegState; gross: number; termine: readonly string[] }) {
  if (!v.nextDate) return null;
  const nummer = dauerbelegText(v.reference.trim(), v.nextDate);
  const notiz = dauerbelegText(v.note.trim(), v.nextDate);
  const danach = termine.slice(1);
  return (
    <section className="card stack" aria-labelledby="dauerbeleg-vorschau">
      <h2 id="dauerbeleg-vorschau">Nächster Beleg</h2>
      <p className="small" style={{ margin: 0 }}>
        Am {formatDate(v.nextDate)}, {formatEuro(gross)}
      </p>
      {(nummer || notiz) && (
        <ul className="small" style={{ margin: 0 }}>
          {nummer && <li>Rechnungsnummer: {nummer}</li>}
          {notiz && <li style={{ whiteSpace: "pre-wrap" }}>Notiz: {notiz}</li>}
        </ul>
      )}
      {danach.length > 0 && (
        <p className="small muted" style={{ margin: 0 }}>
          Danach am {danach.map((t) => formatDate(t)).join(" und ")}.
        </p>
      )}
    </section>
  );
}
