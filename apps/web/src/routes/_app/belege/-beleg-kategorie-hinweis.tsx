import { KATEGORIE_BEISPIEL } from "../../../components/KategorieGruppen.ts";
import { formatDate } from "../../../lib/format.ts";
import { vorgabe } from "./-beleg-davon-privat.tsx";
import { istAnteil } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/**
 * Wie Belege des Lieferanten bisher gebucht wurden (#295), über den Positionen; ohne solche ein Beispiel zur Wahl. „Übernehmen“ setzt die Kategorie in jede
 * Position ohne Kategorie.
 */
export function KategorieHinweis({ f, data }: { f: DocumentFormState; data: Detail }) {
  const hint = data.categoryHint;
  if (f.readOnly) return null;
  const ohne = f.positionen.filter((p) => !istAnteil(p) && p.category === "");
  // Ohne frühere Belege des Lieferanten ein Beispiel, solange eine Position noch keine Kategorie hat (#1253)
  if (!hint) return ohne.length > 0 ? <p className="small muted">{KATEGORIE_BEISPIEL}</p> : null;
  const label = data.categories.find((c) => c.value === hint.category)?.label ?? hint.category;
  return (
    <p className="small muted">
      Bisher {hint.count === hint.total ? `${hint.count}×` : `${hint.count} von ${hint.total} Belegen`} als {label} gebucht, zuletzt am {formatDate(hint.last)}
      {ohne.length > 0 && (
        <>
          {", "}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              // Wie die Wahl im Feld: Mit Vorgabe der Firmendaten steht darunter der Vorschlag zum Privatanteil (#2274)
              for (const p of ohne) f.updatePosition(p.key, { category: hint.category as typeof p.category, vorschlag: vorgabe(data, hint.category) !== null });
            }}
          >
            für Positionen ohne Kategorie übernehmen
          </button>
        </>
      )}
      .
    </p>
  );
}
