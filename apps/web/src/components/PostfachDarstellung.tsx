import { PreviewDialog } from "./PreviewDialog.tsx";
import { UebernahmeAnsicht } from "./UebernahmeVorschau.tsx";
import type { Darstellung } from "./use-postfach-darstellung.ts";

/** Eine wartende XML-Rechnung aus „Zu übernehmen“, als Darstellung aus dem XML (#4203) */
export function PostfachDarstellung({ titel, geladen, onClose }: Omit<Darstellung, "lauf"> & { onClose: () => void }) {
  return (
    <PreviewDialog
      label={titel}
      caption="XML-Datei"
      onClosing={() => {}}
      onDismissed={() => {}}
      onClose={onClose}
      designPanel={null}
      designOpen={false}
      onToggleDesign={() => {}}
    >
      {!geladen ? (
        <p className="muted" role="status">
          Vorschau wird geladen …
        </p>
      ) : geladen.eRechnung?.art === "ansicht" ? (
        <UebernahmeAnsicht file={geladen.file} eRechnung={geladen.eRechnung} />
      ) : (
        <p className="muted">Für diese Datei gibt es keine Darstellung. Schließe das Fenster und lade die XML-Datei über das Menü der Zeile herunter.</p>
      )}
    </PreviewDialog>
  );
}
