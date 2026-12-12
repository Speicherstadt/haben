import { type Cents, formatDecimal, parseEuro } from "@haben/core";
import type { FieldErrors } from "../../../lib/use-submit-check.ts";

/** Fehler beim Ausbuchen des Rests einer Rechnung (#1270): Betrag über 0 bis zum offenen Rest, Datum */
export function ausbuchenFehler({
  betrag,
  offen,
  datum,
  nachKorrekturen = false,
}: {
  betrag: string;
  offen: Cents;
  datum: string;
  /** Offene Korrekturen mindern den Rest (#2136): die Meldung sagt dann „Rest nach Korrekturen“ */
  nachKorrekturen?: boolean;
}): FieldErrors<"betrag" | "datum"> {
  return {
    betrag: betragFehler(betrag, offen, nachKorrekturen ? "Rest nach Korrekturen" : "offenen Rest"),
    datum: datum ? null : "Datum fehlt.",
  };
}

/** Fehler am Feld „Betrag“: fehlt, nicht lesbar, nicht über 0 oder über dem Rest */
function betragFehler(betrag: string, offen: Cents, rest: string): string | null {
  if (betrag.trim() === "") return "Betrag fehlt.";
  const cents = parseEuro(betrag);
  if (cents === null) return "Betrag ist ungültig.";
  if (cents <= 0) return "Betrag muss über 0 sein.";
  return cents > offen ? `Betrag darf nicht über dem ${rest} von ${formatDecimal(offen)} liegen.` : null;
}
