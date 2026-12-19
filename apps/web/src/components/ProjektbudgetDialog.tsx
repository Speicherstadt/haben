import { projektHinweisText } from "../lib/projektbudget.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import type { ProjektRueckfrage } from "./invoice-editor-types.ts";

/**
 * Rückfrage beim Festschreiben, wenn die Rechnung das Budget ihres Projekts übersteigt oder die Leistung nach dem Ende des
 * Projekts liegt. Das Budget ist eine Planungsangabe: Festschreiben bleibt möglich, die Person bestätigt den Stand.
 */
export function ProjektbudgetDialog({ warnung, onClose, onConfirm }: { warnung: ProjektRueckfrage; onClose: () => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      open
      title="Rechnung über das Projekt hinaus festschreiben?"
      confirmLabel="Trotzdem festschreiben"
      facts={[{ label: "Projekt", value: warnung.projectName, strong: true }]}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {warnung.warnings.map((w) => (
        <p key={w.kind}>{projektHinweisText(w)}</p>
      ))}
      <p>
        Das Budget bucht nichts; es zeigt nur, wie viel vom vereinbarten Rahmen schon abgerechnet ist. Erhöhe es am Kontakt, wenn der Kunde mehr beauftragt hat.
      </p>
      <p>Bei Abbruch bleibt die Rechnung als Entwurf gespeichert.</p>
    </ConfirmDialog>
  );
}
