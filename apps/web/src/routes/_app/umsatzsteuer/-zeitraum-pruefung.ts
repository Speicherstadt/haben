import { formatDecimal, KENNZAHL_GRENZE } from "@haben/core";
import type { FormEvent } from "react";
import { type FieldErrors, useSubmitCheck } from "../../../lib/use-submit-check.ts";

/** Fehler einer Kennzahl; die Meldung nennt sie, wie die Zeile sie zeigt („kz81“ → „Kz 81“) */
function kennzahlFehler(feld: string, cents: number | null): string | null {
  const name = feld.replace(/^kz/, "Kz ");
  if (cents === null) return `${name} ist kein gültiger Betrag.`;
  // Kz 50 ist im ERiC-Schema nie negativ (GanzzahlNichtNeg), wie in `saveVatDraft` (#1267)
  const untergrenze = feld === "kz50" ? 0 : -KENNZAHL_GRENZE;
  return cents < untergrenze || cents > KENNZAHL_GRENZE
    ? `${name} muss zwischen ${formatDecimal(untergrenze)} und ${formatDecimal(KENNZAHL_GRENZE)} liegen.`
    : null;
}

/**
 * Fehler der von Hand überschriebenen Voranmeldung (#1270): je Kennzahl ein nicht lesbarer Betrag oder einer über der Grenze
 * (negative sind erlaubt, etwa wenn Gutschriften überwiegen, außer bei Kz 50), dazu die Begründung mit mindestens 10 Zeichen, beides wie im
 * Schema von `saveVatDraft`
 */
export function manuellFehler<K extends string>(parsed: Readonly<Record<K, number | null>>, reason: string): FieldErrors<K | "reason"> {
  const fehler = Object.fromEntries(
    (Object.entries(parsed) as [K, number | null][]).map(([feld, cents]) => [feld, kennzahlFehler(feld, cents)]),
  ) as FieldErrors<K | "reason">;
  fehler.reason = reason.trim().length >= 10 ? null : "Begründung der Abweichung muss mindestens 10 Zeichen lang sein.";
  return fehler;
}

/**
 * „Entwurf speichern“ und „Nur prüfen“ oder „Senden“ im ELSTER-Kasten prüfen beim Druck statt gesperrt zu sein (DESIGN.md,
 * Gesperrte Knöpfe): von Hand die Kennzahlen und die Begründung, aus den Buchungen nichts davon (`ohne` alle Schlüssel)
 */
export function usePruefungBeimSpeichern<K extends string>(
  parsed: Readonly<Record<K, number | null>>,
  reason: string,
  mode: "berechnet" | "manuell",
  onSave: (event: FormEvent) => void,
) {
  const pruefung = useSubmitCheck(manuellFehler(parsed, reason));
  const alle = [...Object.keys(parsed), "reason"] as (K | "reason")[];
  const check = () => pruefung.check(mode === "berechnet" ? alle : []);
  const speichern = (event: FormEvent) => {
    event.preventDefault();
    if (check()) onSave(event);
  };
  return { pruefung, check, speichern };
}
