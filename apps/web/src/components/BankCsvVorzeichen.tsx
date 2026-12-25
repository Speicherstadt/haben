import type { BankCsvMapping } from "@haben/import/bank-zuordnung";
import { vorzeichenZaehlt } from "./bank-csv-zuordnung-start.ts";
import { NewTabLink } from "./NewTabLink.tsx";

const DOKU = "https://haben.app/bank-spaltenzuordnung.html";

/**
 * „Vorzeichen umkehren“ und die Hinweise dazu (#521). Den Haken gibt es nur, solange das Vorzeichen am Betrag die Richtung
 * angibt. Die Live-Region darunter steht immer da und sagt an, was eine Änderung an einem anderen Feld bewirkt: Der
 * gesetzte Haken entfällt, Richtung und Vorzeichen weichen von der Zuordnung am Konto ab, oder eine Spalte nennt die
 * Richtung, ist aber nicht zugeordnet, weil sie auch aus einem DATEV-Buchungsstapel stammen kann (`unassignedDirection`).
 */
export function VorzeichenFeld({
  mapping,
  geaendert,
  entfallen,
  offen,
  onInvertSign,
}: {
  mapping: BankCsvMapping;
  /** Richtung oder Vorzeichen sind anders als in der gespeicherten Zuordnung für diese Kopfzeile */
  geaendert: boolean;
  /** Der Haken war gesetzt und entfällt durch eine zugeordnete Spalte */
  entfallen: boolean;
  /** Name der Spalte, die wohl die Richtung nennt und die man selbst zuordnen muss */
  offen: string | null;
  onInvertSign: (invertSign: boolean) => void;
}) {
  return (
    <>
      {vorzeichenZaehlt(mapping) && (
        <div className="checkbox-hinted">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={mapping.invertSign ?? false}
              onChange={(e) => onInvertSign(e.target.checked)}
              aria-describedby="csv-zuordnung-vorzeichen-hint"
            />
            Vorzeichen umkehren
          </label>
          <span id="csv-zuordnung-vorzeichen-hint" className="field-hint">
            Wenn Ausgänge in der Datei ohne Minus stehen und Eingänge mit, wie bei manchen Kreditkarten.
          </span>
        </div>
      )}
      <div className="field-hint stack" aria-live="polite">
        {entfallen && <span>„Vorzeichen umkehren“ entfällt: Die neue Spalte sagt schon, was ein Ausgang ist.</span>}
        {offen && (
          <div className="banner">
            <span style={{ position: "relative" }}>
              Ohne Richtung erkennt Haben Ausgänge nur am Vorzeichen. Ist die Datei ein Kontoauszug der Bank, wähle „{offen}“ als Richtung. In einem
              DATEV-Buchungsstapel kann S dort auch ein Eingang sein: Importiere dann lieber den Kontoauszug.{" "}
              <NewTabLink href={`${DOKU}#richtung-und-vorzeichen`}>Richtung und Vorzeichen</NewTabLink>
            </span>
          </div>
        )}
        {geaendert && (
          <div className="banner">
            {/* relative hält den unsichtbaren Zusatz des Links im Dialog, sonst rollt er am schmalen Handy seitlich */}
            <span style={{ position: "relative" }}>
              Richtung oder Vorzeichen sind anders als beim letzten Import in dieses Konto. Prüfe die Vorschau: Ausgänge brauchen ein Minus. Fehlt es, stell die
              Einstellung wieder zurück. Schon importierte Umsätze ändert Haben nicht: Enthält die Datei sie noch einmal, stehen sie danach doppelt da, als
              Eingang und als Ausgang. <NewTabLink href={`${DOKU}#mit-falschem-vorzeichen-importiert`}>Mit falschem Vorzeichen importiert?</NewTabLink>
            </span>
          </div>
        )}
      </div>
    </>
  );
}

/** Allgemeiner Hinweis zu Dubletten nach einer Änderung an der gespeicherten Zuordnung */
export function DublettenHinweis(_props: { vorzeichen: boolean }) {
  return (
    <div className="banner banner-info">
      Geändert gegenüber der gespeicherten Zuordnung: Umsätze, die schon importiert sind, erkennt Haben dann nicht mehr als Dubletten.
    </div>
  );
}
