import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";

/**
 * Endbereich im Feld von Combobox und Auswahl: Symbolknöpfe vor dem Pfeil, der immer ganz rechts steht. `fieldEndStyle`
 * gehört an die Hülle des Felds und reserviert rechts Platz je Symbol (`--field-icons`, styles.css), damit weder Wert
 * noch Platzhalter darunter laufen; beide enden mit Auslassungszeichen. Die Zahl steht als Text, sonst hängt React „px“ an
 * und `calc` in styles.css wird ungültig.
 */
export const fieldEndStyle = (icons: readonly ReactNode[]): CSSProperties | undefined =>
  icons.length > 0 ? ({ "--field-icons": String(icons.length) } as CSSProperties) : undefined;

export function FieldEnd({ icons }: { icons: readonly ReactNode[] }) {
  if (icons.length === 0) return null;
  return <div className="field-end">{icons}</div>;
}

/**
 * Ein Symbolknopf im Endbereich, etwa „Kontakt bearbeiten“; Klickfläche 24px, auf Touchgeräten 44px. Der Name steht in
 * `label`. `onClick` bekommt den Klick, etwa um nach einem Dialog den Fokus an den Knopf zurückzugeben.
 */
export function FieldIcon({
  label,
  icon,
  onClick,
  disabled = false,
  busy = false,
}: {
  label: string;
  icon: IconName;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Die Aktion lädt noch, etwa den Kontakt für den Dialog: angesagt, ein weiterer Klick tut nichts */
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      className="field-icon"
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={(event) => {
        if (!busy) onClick(event);
      }}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}
