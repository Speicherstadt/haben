import type { FormEvent } from "react";

/** Auswahl, Kontrollkästchen und Radio: Ihre eigenen Handler laufen erst bei `change` */
const waehltMitChange = (ziel: EventTarget) =>
  ziel instanceof HTMLSelectElement || (ziel instanceof HTMLInputElement && (ziel.type === "checkbox" || ziel.type === "radio"));

/**
 * Für ein `<form>`, das auf jede Eingabe hört: `<form {...beiEingabe(melden)}>`. Keins der beiden Ereignisse reicht allein:
 *
 * - `change` kommt bei Textfeldern erst beim Verlassen, am Formular auch über `onChange`: Nur an Eingabefeldern selbst
 *   macht Redact daraus `input`.
 * - `input` kommt bei Auswahl und Kontrollkästchen vor `change`. Setzt das Formular da schon einen State, zeichnet Redact vor
 *   `change` neu und stellt das Feld auf den alten Wert zurück: Die Wahl ist weg, bevor das Feld sie meldet (#3857).
 */
export function beiEingabe(melden: (event: FormEvent<HTMLFormElement>) => void) {
  const hoeren = (event: FormEvent<HTMLFormElement>) => {
    if (event.type === (waehltMitChange(event.target) ? "change" : "input")) melden(event);
  };
  return { onInput: hoeren, onChange: hoeren };
}
