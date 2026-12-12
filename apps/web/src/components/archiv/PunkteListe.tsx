import { TrimmedList } from "../TrimmedList.tsx";

export type Punkt = { key: string; text: string };

/**
 * Hinweise und nicht Übernommenes eines Umzugslaufs (#355): offen unter einer kleinen Überschrift statt zugeklappt hinter
 * einem `▶`, lange Listen gekürzt wie jede Liste (`TrimmedList`). Jeder Punkt ist eine Zeile Text.
 */
export function PunkteListe({ titel, punkte, noun }: { titel: string; punkte: readonly Punkt[]; noun: string }) {
  if (punkte.length === 0) return null;
  return (
    <div className="punkte-liste">
      <h3 className="punkte-titel">{titel}</h3>
      <TrimmedList
        items={punkte}
        noun={noun}
        title={titel}
        renderItem={(p) => (
          <p key={p.key} className="punkte-zeile">
            {p.text}
          </p>
        )}
      />
    </div>
  );
}

/** Was ein Abruf oder Upload nicht übernommen hat, als Punkte: Nummer (sonst Kennung) und Grund */
export const fehlerPunkte = (failed: readonly { lexofficeId: string; number?: string | null; message: string }[]): Punkt[] =>
  failed.map((f) => ({ key: f.lexofficeId, text: `${f.number || f.lexofficeId}: ${f.message}` }));
