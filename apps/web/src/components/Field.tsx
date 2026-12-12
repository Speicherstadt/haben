import { type CSSProperties, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { eingabeFehler } from "../lib/felder-pruefen.ts";

/** Gehört aufs Eingabefeld, damit Feldname, Hinweis und Fehler mit ihm verbunden sind */
export interface FieldControlProps {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
}

/**
 * Feldname, Eingabefeld und Hinweis in der Form, die alle Formulare teilen.
 *
 * Bewusst kein umschließendes `<label>`: Dessen Fläche reicht über die ganze Zeile, ein Klick neben den Feldnamen träfe
 * das Feld, und ein Hinweis darin würde zum zugänglichen Namen des Felds. Hier ist das `<label>` nur so breit wie der
 * Feldname (`.field-label`).
 *
 * children bekommt die Eigenschaften und gibt sie ans Feld weiter, so geht es für `input`, `select` und eigene Komponenten
 * gleich; das `<label>` hat die id `<id>-label`, damit eine aufgeklappte Liste (`Select`) denselben Namen trägt. describedBy nennt Hinweise, die außerhalb stehen, etwa einen gemeinsamen für zwei Felder. announceError liest
 * einen Fehler sofort vor, wenn er erst nach einer Aktion erscheint und der Fokus bleibt, etwa eine Antwort des Servers;
 * beim Tippen wäre das zu viel. Fehler aus useSubmitCheck brauchen es nicht: Der Fokus geht ins Feld und liest sie mit. className und style
 * gehören an die Hülle, etwa für `gridColumn`. hideLabel nimmt den Feldnamen aus dem Bild, er bleibt für Screenreader und
 * Sprachsteuerung (Suchfelder ohne sichtbare Beschriftung). `id` ersetzt die erzeugte, wo andere Teile das Feld über
 * sie finden, etwa eine Position des Belegs über `position-betrag-<key>`. Ohne `error` zeigt das Feld selbst, was eine Regel am
 * Eingabefeld meldet (`required`, `pattern`, `min` …), sobald `felderPruefen` sie beim Absenden prüft (`useConstraintError`).
 */
export function Field({
  label,
  hint,
  error,
  describedBy,
  announceError = false,
  hideLabel = false,
  className,
  style,
  id: idProp,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  describedBy?: string | undefined;
  announceError?: boolean;
  hideLabel?: boolean;
  className?: string;
  style?: CSSProperties;
  id?: string;
  children: (control: FieldControlProps) => ReactNode;
}) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const wrapper = useRef<HTMLDivElement>(null);
  const constraintError = useConstraintError(wrapper);
  const shownError = error ?? constraintError ?? undefined;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = shownError ? `${id}-error` : undefined;
  const description = [describedBy, hintId, errorId].filter(Boolean).join(" ");
  return (
    <div ref={wrapper} className={className ? `field ${className}` : "field"} style={style}>
      <label id={`${id}-label`} className={hideLabel ? "field-label visually-hidden" : "field-label"} htmlFor={id}>
        {label}
      </label>
      {children({ id, "aria-describedby": description || undefined, "aria-invalid": shownError ? true : undefined })}
      {errorId && (
        <span id={errorId} className="field-error" role={announceError ? "alert" : undefined}>
          {shownError}
        </span>
      )}
      {hintId && (
        <span id={hintId} className="field-hint">
          {hint}
        </span>
      )}
    </div>
  );
}

/**
 * Fehler aus den Regeln am Eingabefeld, statt der Blase des Browsers: `invalid` (von `felderPruefen`) zeigt ihn, danach
 * folgt er der Eingabe und verschwindet, sobald die Angabe stimmt. `invalid` steigt nicht auf, deshalb in der Capture-Phase.
 */
function useConstraintError(wrapper: RefObject<HTMLDivElement | null>): string | null {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    // Der Name über dem Feld ohne Zusatz in Klammern: „Betrag“ statt „Betrag (€)“, „Text“ statt „Text (optional)“
    const fieldName = () => (element.querySelector(":scope > .field-label")?.textContent ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim() || "Feld";
    const check = (event: Event) => {
      const control = event.target;
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement)
        return eingabeFehler(control, fieldName());
      return null;
    };
    const onInvalid = (event: Event) => setError(check(event));
    // Nach dem ersten Fehler folgt er der Eingabe; vorher meldet Tippen nichts
    const onInput = (event: Event) => setError((previous) => (previous === null ? null : check(event)));
    element.addEventListener("invalid", onInvalid, true);
    element.addEventListener("input", onInput);
    element.addEventListener("change", onInput);
    return () => {
      element.removeEventListener("invalid", onInvalid, true);
      element.removeEventListener("input", onInput);
      element.removeEventListener("change", onInput);
    };
  }, [wrapper]);
  return error;
}
