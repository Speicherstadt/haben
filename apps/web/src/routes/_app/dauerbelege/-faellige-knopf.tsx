import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { formatDate } from "../../../lib/format.ts";
import type { FaelligeBelege } from "./-faellige.ts";

/** „1 Beleg“ / „13 Belege“ */
const belege = (anzahl: number) => (anzahl === 1 ? "1 Beleg" : `${anzahl} Belege`);

/**
 * „fällige jetzt anlegen“ mit Rückfrage (#3094). Der Lauf legt je Termin einen Beleg an; beginnt ein Dauerbeleg in
 * der Vergangenheit, holt er alle verpassten Termine nach. Der Knopf nennt deshalb die Zahl der Belege (nicht die der
 * Vorlagen), und die Rückfrage sagt, seit wann sie entstehen, bevor etwas angelegt wird.
 */
export function FaelligeJetztAnlegen({ faellig, busy, onRun }: { faellig: FaelligeBelege; busy: boolean; onRun: () => void }) {
  const [offen, setOffen] = useState(false);
  const { anzahl, erster, letzter, vorlagen } = faellig;
  // Der Knopf steht nur, wenn etwas fällig ist; dann gibt es auch Termine zu nennen
  if (erster === null || letzter === null) return null;
  return (
    <>
      <button type="button" className="btn" onClick={() => setOffen(true)} disabled={busy}>
        {anzahl === 1 ? "1 fälligen Beleg jetzt anlegen" : `${anzahl} fällige Belege jetzt anlegen`}
      </button>
      <ConfirmDialog
        open={offen}
        title={`${belege(anzahl)} anlegen?`}
        confirmLabel={`${belege(anzahl)} anlegen`}
        facts={[
          { label: "Belege", value: String(anzahl), strong: true },
          { label: "Erster Termin", value: formatDate(erster) },
          { label: "Letzter Termin", value: formatDate(letzter) },
          { label: vorlagen === 1 ? "Dauerbeleg" : "Dauerbelege", value: String(vorlagen) },
        ]}
        onConfirm={() => {
          setOffen(false);
          onRun();
        }}
        onClose={() => setOffen(false)}
      >
        <p style={{ margin: 0 }}>
          Zu jedem Termin entsteht ein Beleg zum Prüfen, gebucht wird nichts. Verpasste Termine holt der Lauf mit ihrem Datum nach, damit kein Zeitraum des
          Vertrags fehlt; jeden Beleg buchst du wie jeden anderen, auch im Bankabgleich.
        </p>
      </ConfirmDialog>
    </>
  );
}
