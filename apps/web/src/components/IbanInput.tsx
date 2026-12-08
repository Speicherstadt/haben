import { gruppierteIban } from "@haben/core";
import { type ChangeEvent, type ComponentProps, type KeyboardEvent, useRef } from "react";

/** Eine deutsche IBAN: DE, zwei Prüfziffern und 18 Ziffern (ISO 13616) — mehr nimmt das Feld nicht an */
const DE_IBAN_ZIFFERN = 20;

/**
 * IBAN, wie sie im Feld steht: Eine deutsche IBAN in Vierergruppen (DE00 XXXX XXXX …), alles groß geschrieben. Nach
 * dem Ländercode nimmt sie nur Ziffern an und höchstens zwanzig — die Form bleibt beim Tippen korrekt, Buchstaben
 * hinter dem DE fallen still. IBANs anderer Länder bleiben, wie sie getippt sind — ihre Gruppierung folgt, sobald
 * Haben auch ihren Aufbau kennt.
 */
export function ibanEingabe(value: string): string {
  const kompakt = value.replace(/\s+/g, "");
  if (!/^de/i.test(kompakt)) return value.toUpperCase();
  return gruppierteIban(`DE${kompakt.slice(2).replace(/\D/g, "").slice(0, DE_IBAN_ZIFFERN)}`);
}

/**
 * IBAN, wie sie beim Öffnen eines Felds steht: eine deutsche gruppiert, alle anderen, wie sie gespeichert sind — ohne
 * den Buchstaben-Filter und ohne die Kappung, denn hier steht ein Wert, nicht etwas, das jemand gerade tippt. Ein
 * ungültiger alter deutscher Wert bleibt so sichtbar, wie er in der Datenbank steht (#914), und ein Speichern ohne
 * Anfassen ändert ihn nicht.
 */
export function ibanAnzeige(iban: string): string {
  return /^de/i.test(iban.replace(/\s+/g, "")) ? gruppierteIban(iban) : iban;
}

/**
 * Position der Schreibmarke, nachdem `alt` zu `neu` umgeformt wurde: Ist der Wert derselbe, bleibt sie, wo sie war.
 * Sonst steht sie hinter demselben Zeichen (ohne Leerzeichen) wie vorher, also da, wo weitergetippt wird.
 */
export function ibanCaret(alt: string, caret: number, neu: string): number {
  if (alt.toUpperCase() === neu.toUpperCase()) return Math.min(caret, neu.length);
  let zeichen = 0;
  for (let i = 0; i < caret && i < alt.length; i++) if (alt[i] !== " ") zeichen++;
  let pos = 0;
  for (; pos < neu.length && zeichen > 0; pos++) if (neu[pos] !== " ") zeichen--;
  return pos;
}

type IbanInputProps = Omit<ComponentProps<"input">, "value" | "onChange" | "defaultValue"> & {
  value: string;
  onChange: (iban: string) => void;
};

/**
 * Eingabefeld für eine IBAN, das beim Tippen selbst umformt (ibanEingabe). Die Schreibmarke setzt das Feld selbst,
 * denn React setzt sie bei einem kontrollierten Feld ans Ende, wenn Leerzeichen dazukommen oder fallen.
 */
export function IbanInput({ value, onChange, onKeyDown, ref, ...props }: IbanInputProps) {
  const input = useRef<HTMLInputElement>(null);

  function uebernehmen(wert: string, caret: number, marke?: number) {
    const element = input.current;
    const neu = ibanEingabe(wert);
    if (neu !== value) onChange(neu);
    if (!element) return;
    // Auch ohne neuen Zustand (etwa wenn nur ein Leerzeichen fällt) zeigt das Feld schon die umgeformte IBAN
    const position = marke === undefined ? ibanCaret(wert, caret, neu) : Math.min(marke, neu.length);
    if (element.value !== neu) element.value = neu;
    element.setSelectionRange(position, position);
  }

  function aendern(event: ChangeEvent<HTMLInputElement>) {
    uebernehmen(event.currentTarget.value, event.currentTarget.selectionStart ?? event.currentTarget.value.length);
  }

  function taste(event: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    const element = event.currentTarget;
    if (event.defaultPrevented || element.selectionStart === null || element.selectionStart !== element.selectionEnd) return;
    const start = element.selectionStart;
    // Auf dem Leerzeichen einer Gruppe würde die Taste nur es entfernen, und die Umformung stellte es sofort wieder
    // her: Dann verschwindet stattdessen die benachbarte Ziffer
    if (event.key === "Backspace" && start >= 2 && element.value[start - 1] === " ") {
      event.preventDefault();
      uebernehmen(element.value.slice(0, start - 2) + element.value.slice(start - 1), start - 1);
    } else if (event.key === "Delete" && element.value[start] === " ") {
      event.preventDefault();
      // Die Schreibmarke steht hinter dem Leerzeichen, wo die entfernte Ziffer war: Eine neu getippte rückt genau dorthin
      uebernehmen(element.value.slice(0, start + 1) + element.value.slice(start + 2), start + 1, start + 1);
    }
  }

  return (
    <input
      {...props}
      ref={(element) => {
        input.current = element;
        if (typeof ref === "function") ref(element);
        else if (ref) ref.current = element;
      }}
      value={value}
      onChange={aendern}
      onKeyDown={taste}
    />
  );
}
