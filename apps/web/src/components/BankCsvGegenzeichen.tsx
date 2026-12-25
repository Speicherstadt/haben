import { NewTabLink } from "./NewTabLink.tsx";

/*
 * Richtung oder „Vorzeichen umkehren“ erst nach einem Import eingestellt (#521): Schon importierte Umsätze bleiben mit dem
 * alten Vorzeichen stehen. Der Hinweis steht im Dialog, sobald die Zuordnung davon abweicht.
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
