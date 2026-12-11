import { formatDecimal, parseEuro } from "@haben/core";
import type { FieldErrors } from "../../lib/use-submit-check.ts";

/** Höchstbetrag einer Ausschüttung wie im Schema des Servers (`ausschuettungSchema`) */
const HOECHSTBETRAG = 100_000_000_000_00;

/**
 * Fehler beim Berechnen des Steuerabzugs einer Ausschüttung (#1277): je Feld eine Meldung, Grenzen wie der Server. Auszahlungstag
 * vor dem Beschluss und Geschäftsjahr nach dessen Jahr nimmt das Schema an, `ausschuettungVorschlag` sperrt dann das Buchen.
 */
export function ausschuettungFehler({
  beschluss,
  auszahlungstag,
  geschaeftsjahr,
  betrag,
}: {
  beschluss: string;
  auszahlungstag: string;
  geschaeftsjahr: string;
  betrag: string;
}): FieldErrors<"beschluss" | "auszahlungstag" | "geschaeftsjahr" | "betrag"> {
  const jahr = Number(geschaeftsjahr.trim());
  const beschlussjahr = Number(beschluss.slice(0, 4));
  const brutto = parseEuro(betrag);
  const jahrGueltig = /^\d{4}$/.test(geschaeftsjahr.trim()) && jahr >= 1900 && jahr <= 2999;
  return {
    beschluss: beschluss ? null : "Datum des Beschlusses fehlt.",
    auszahlungstag: auszahlungstag && beschluss && auszahlungstag < beschluss ? "Auszahlungstag darf nicht vor dem Beschluss liegen." : null,
    geschaeftsjahr: !jahrGueltig
      ? "Geschäftsjahr muss vierstellig sein."
      : beschluss && jahr > beschlussjahr
        ? `Geschäftsjahr darf höchstens ${beschlussjahr} sein.`
        : null,
    betrag: betragFehler(brutto),
  };
}

/** Fehler am Feld „Ausschüttung brutto“: nicht lesbar, nicht über 0 oder über dem Höchstbetrag */
function betragFehler(brutto: number | null): string | null {
  if (brutto === null) return "Ausschüttung brutto ist kein gültiger Betrag.";
  if (brutto <= 0) return "Ausschüttung brutto muss über 0 sein.";
  return brutto > HOECHSTBETRAG ? `Ausschüttung brutto darf höchstens ${formatDecimal(HOECHSTBETRAG)} sein.` : null;
}
