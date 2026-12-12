import { steuerSatzHinweise, type SatzsteuerZeile } from "@haben/core";
import { Icon } from "../../../components/Icon.tsx";

/*
 * Hinweis am Beleg, wenn die ausgewiesene Steuer nicht zu Netto × Satz passt (#2790, Rest aus #2485): Steht eine Position
 * ohne Umsatzsteuer im Satz der Hauptleistung, stimmen Summe und Vorsteuer, aber das Netto liegt auf dem falschen
 * Aufwandskonto; ohne Hinweis merkt es niemand. Geprüft wird der Eingabestand des Formulars, damit der Hinweis auch eine
 * geratene Steuer und die Eingabe von Hand trifft und mit der Korrektur wieder verschwindet.
 *
 * Nur ein Hinweis, keine Sperre: Speichern und Buchen bleiben möglich. An einem gebuchten Beleg steht er nicht; dort wird
 * nichts neu bewertet.
 */

/** Die Hinweise aus den Satzzeilen des Eingabestands, in der Währung des Belegs; an einem gebuchten Beleg keiner */
export function steuerHinweiseAmBeleg(f: { parsed: readonly SatzsteuerZeile[]; foreign?: boolean; currencyCode?: string }, locked: boolean): string[] {
  return locked ? [] : steuerSatzHinweise(f.parsed, f.foreign && f.currencyCode ? f.currencyCode : "EUR");
}

/** Die Hinweise über dem Formular; ohne Hinweis rendert die Komponente nichts */
export function SteuerSatzHinweis({ hinweise }: { hinweise: readonly string[] }) {
  if (hinweise.length === 0) return null;
  return (
    <div className="banner" role="status">
      <Icon name="alert" />
      <span>{hinweise.join(" ")}</span>
    </div>
  );
}
