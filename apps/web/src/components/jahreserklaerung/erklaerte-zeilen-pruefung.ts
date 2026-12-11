import { type Cents, formatDecimal, parseEuro } from "@haben/core";
import type { FieldErrors } from "../../lib/use-submit-check.ts";
import { ZEILENBETRAG_GRENZE } from "../../lib/zeilenwerte.ts";

// Dieselbe Grenze wie der Server; ohne sie stand dessen Meldung englisch über der Knopfzeile
const BEREICH = `zwischen ${formatDecimal(-ZEILENBETRAG_GRENZE)} und ${formatDecimal(ZEILENBETRAG_GRENZE)}`;

/**
 * Die eingetippten Zeilenwerte (#1270): gelesene Zeilen, je Feld ein Fehler für einen nicht lesbaren Wert und die Zahl der
 * ausgefüllten Felder. Leer heißt „nicht speichern“, 0 und negative Beträge bis zur Grenze des Servers sind gültige Zeilen.
 * `text` ist der Name der Zeile, wie er über dem Feld steht.
 */
export function erklaerteZeilen(
  felder: readonly { field: string; text: string }[],
  werte: Readonly<Record<string, string>>,
): { zeilen: { field: string; amount: Cents }[]; fehler: FieldErrors<string>; eingetragen: number } {
  const zeilen: { field: string; amount: Cents }[] = [];
  const fehler: FieldErrors<string> = {};
  let eingetragen = 0;
  for (const { field, text: name } of felder) {
    const text = werte[field] ?? "";
    fehler[field] = null;
    if (!text.trim()) continue;
    eingetragen++;
    const cents = parseEuro(text);
    if (cents === null) fehler[field] = `${name} ist kein gültiger Betrag.`;
    else if (Math.abs(cents) > ZEILENBETRAG_GRENZE) fehler[field] = `${name} muss ${BEREICH} liegen.`;
    else zeilen.push({ field, amount: cents });
  }
  return { zeilen, fehler, eingetragen };
}
