import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { NewTabLink } from "./NewTabLink.tsx";

/*
 * Richtung oder „Vorzeichen umkehren“ erst nach einem Import eingestellt (#521): Schon importierte Umsätze bleiben mit dem
 * alten Vorzeichen stehen. Der Hinweis steht im Dialog, sobald die Zuordnung davon abweicht; die Rückfrage kommt, wenn der
 * Server solche Umsätze wirklich gefunden hat.
 */

const AUSWEG = "https://haben.app/bank-spaltenzuordnung.html#mit-falschem-vorzeichen-importiert";

export function VorzeichenGeaendert() {
  return (
    <div className="banner banner-info">
      <span>
        Richtung oder Vorzeichen sind anders als beim letzten Import in dieses Konto. Umsätze, die schon importiert sind, bleiben mit dem alten Vorzeichen
        stehen. Enthält die Datei sie noch einmal, stehen sie doppelt da, als Eingang und als Ausgang.{" "}
        <NewTabLink href={AUSWEG}>So wird das Konto wieder richtig</NewTabLink>
      </span>
    </div>
  );
}

export function UmgekehrteBestaetigen({ anzahl, onConfirm, onClose }: { anzahl: number; onConfirm: () => void; onClose: () => void }) {
  return (
    <ConfirmDialog
      open
      title="Umsätze mit umgekehrtem Vorzeichen doppelt importieren?"
      confirmLabel="Trotzdem importieren"
      danger
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        {anzahl === 1 ? "1 Umsatz dieser Datei steht" : `${anzahl} Umsätze dieser Datei stehen`} am selben Tag, mit gleichem Text und umgekehrtem Vorzeichen
        schon im Konto. Wahrscheinlich hast du die Datei schon mit einer anderen Zuordnung importiert.
      </p>
      <p>
        Importierte Umsätze lassen sich nicht löschen. Nach dem Import stünde {anzahl === 1 ? "er" : "jeder davon"} als Eingang und als Ausgang im Konto.{" "}
        <NewTabLink href={AUSWEG}>So wird das Konto stattdessen richtig</NewTabLink>
      </p>
    </ConfirmDialog>
  );
}
