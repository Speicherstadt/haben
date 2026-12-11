import { parseEuro } from "@haben/core";
import type { FieldErrors } from "../../lib/use-submit-check.ts";

/** Fehler beim Anlegen eines Darlehens (#1270): Name, Restschuld bei Übernahme (leer bei einem neuen Darlehen) und ihr Stichtag */
export function darlehenFehler({
  name,
  restschuld,
  stichtag,
}: {
  name: string;
  restschuld: string;
  stichtag: string;
}): FieldErrors<"name" | "restschuld" | "stichtag"> {
  const cents = restschuld.trim() === "" ? 0 : parseEuro(restschuld);
  return {
    name: name.trim() ? null : "Name fehlt.",
    // Der Server nimmt keine negative Restschuld an und zu einer Restschuld nur mit Stichtag (bank/darlehen.ts)
    restschuld: cents === null ? "Restschuld ist kein gültiger Betrag." : cents < 0 ? "Restschuld darf nicht negativ sein." : null,
    stichtag: cents !== null && cents > 0 && stichtag === "" ? "Stichtag der Restschuld fehlt." : null,
  };
}
