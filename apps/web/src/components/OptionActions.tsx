import type { MouseEvent } from "react";
import { Icon } from "./Icon.tsx";
import type { OptionAction } from "./OptionList.tsx";

/**
 * Die Fußzeile der Optionsliste mit den Aktionen, etwa „Neuen Kunden anlegen“; die Zeilen zählen nach den Optionen weiter.
 * Die ids kommen von der Optionsliste (`actionsId`, `optionId`), damit `aria-controls` und `aria-activedescendant` passen.
 */
export function OptionActions({
  groupId,
  rowId,
  actions,
  first,
  active,
  onSelect,
  onHover,
}: {
  groupId: string;
  rowId: (row: number) => string;
  actions: readonly OptionAction[];
  first: number;
  active: number;
  onSelect: (row: number) => void;
  /** Die Maus bewegt sich über eine Aktion; prüft selbst, ob sie sich wirklich bewegt hat (`pointerMoved`) */
  onHover: ((row: number, event: MouseEvent) => void) | undefined;
}) {
  if (actions.length === 0) return null;
  return (
    <div id={groupId} role="group" aria-label="Aktionen" className="option-list-footer">
      {actions.map((action, k) => {
        const index = first + k;
        return (
          // Den Fokus behält das Feld (aria-activedescendant); per Maus bleibt es ein Knopf
          <button
            key={action.key}
            id={rowId(index)}
            type="button"
            tabIndex={-1}
            className={index === active ? "combobox-option option-list-action active" : "combobox-option option-list-action"}
            onClick={() => onSelect(index)}
            onMouseMove={onHover && index !== active ? (event) => onHover(index, event) : undefined}
          >
            <Icon name={action.icon} size={16} />
            <span>{action.label}</span>
          </button>
        );
      })}
    </div>
  );
}
