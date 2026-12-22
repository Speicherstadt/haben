import { type KeyboardEvent, type MouseEvent, type ReactNode, useId, useRef, useState } from "react";
import { createProblem, type TagChoice, type TagRow, tagRows, toggleMessage, toggleTag } from "../lib/tag-picker.ts";
import { useComboboxList } from "../lib/use-combobox-list.ts";
import { useLabelClick } from "../lib/use-label-click.ts";
import { Icon } from "./Icon.tsx";
import { fieldNameOf, OptionSheet, useSheet } from "./OptionSheet.tsx";
import { actionsId, type OptionAction, OptionList, optionId } from "./OptionList.tsx";

export type { TagChoice } from "../lib/tag-picker.ts";

interface TagPickerProps {
  id?: string;
  /** Zugänglicher Name, wenn kein <label htmlFor> zum Feld gehört (Filterleiste) */
  label?: string;
  /** Vorhandene Tags; im Filter mit `uses` */
  tags: readonly TagChoice[];
  /** Gewählte Tags als Namen */
  value: readonly string[];
  onChange: (names: string[]) => void;
  filter?: boolean;
  placeholder?: string;
  disabled?: boolean;
  "aria-describedby"?: string | undefined;
}

/**
 * Feld für mehrere Tags (#2377, DESIGN.md › Tags): Die gewählten stehen als Pillen vor der Einfügemarke, jede mit ×; das
 * Feld wächst in die Höhe. Getippt wird ein Suchtext, die Liste darunter (`OptionList`, Mehrfachauswahl mit Haken) schaltet
 * mit Klick oder Enter an und aus, bleibt offen und leert den Suchtext. Passt kein Tag, legt Enter ihn an (Ausnahme von der
 * Regel der Fußzeile), ebenso „Tag „…“ anlegen“ in der Fußzeile; angelegt wird er erst mit dem Speichern des Formulars.
 * Backspace im leeren Suchtext entfernt die letzte Pille. Am Handy öffnet das Feld ein Blatt mit Suche, Haken und „Fertig“.
 *
 * Im Filter (`filter`) wird nichts angelegt, die Liste zeigt nur Tags mit Einträgen, und ohne Wahl steht „Alle Tags“ da.
 */
export function TagPicker(props: TagPickerProps) {
  const { id, label, tags, value, filter = false, placeholder, disabled = false, "aria-describedby": describedBy } = props;
  const picker = useTagPicker(props);
  const { list, sheet, field } = picker;
  const fromLabelClick = useLabelClick(id);
  const chosenId = useId();
  const shownPlaceholder = value.length > 0 ? undefined : (placeholder ?? (filter ? "Alle Tags" : "Tags wählen oder anlegen"));
  const fieldName = list.open ? fieldNameOf(id, label) : "";
  const describedByAll = [value.length > 0 && chosenId, describedBy].filter(Boolean).join(" ") || undefined;

  const popup = (
    <OptionList
      id={picker.listId}
      label={`${fieldName || "Tags"} Einträge`}
      groups={[{ key: "tags", items: picker.rows.map((row) => ({ key: row.key, label: row.name, selected: row.checked })) }]}
      active={list.active}
      keyboard={list.keyboard}
      onSelect={list.commit}
      checkmark
      multiselectable
      actions={list.visibleActions}
      onOutOfView={list.close}
      empty={<EmptyNote filter={filter} problem={picker.problem} create={picker.create} anyTags={tags.length > 0 || value.length > 0} />}
    />
  );

  return (
    // Ein Druck auf die Fläche neben den Pillen fokussiert die Eingabe und öffnet die Liste wie ein Klick ins Feld; nur
    // für die Maus, die Tastatur erreicht die Eingabe selbst
    <div
      className={["tag-picker combobox", disabled && "disabled"].filter(Boolean).join(" ")}
      onMouseDown={(event: MouseEvent<HTMLDivElement>) => {
        if (disabled || event.target !== event.currentTarget) return;
        event.preventDefault();
        field.current?.focus();
        if (!list.open) list.openList();
      }}
    >
      <TagPills value={value} disabled={disabled} remove={picker.remove} />
      <span className="tag-picker-input">
        <input
          id={id}
          ref={field}
          role="combobox"
          aria-label={label}
          aria-autocomplete={sheet ? undefined : "list"}
          aria-haspopup={sheet ? "dialog" : undefined}
          aria-expanded={sheet ? list.open : list.expanded}
          aria-controls={sheet ? (list.open ? picker.sheetId : undefined) : picker.controls}
          aria-activedescendant={sheet ? undefined : picker.activeId}
          aria-describedby={describedByAll}
          autoComplete="off"
          inputMode={sheet ? "none" : undefined}
          enterKeyHint={filter ? "search" : "enter"}
          value={sheet ? "" : picker.query}
          placeholder={shownPlaceholder}
          disabled={disabled}
          onChange={list.onType}
          onKeyDown={sheet ? (event) => (event.key === "Backspace" ? picker.onKey(event) : list.onSheetFieldKey(event)) : picker.onKey}
          onMouseDown={list.pressedInField}
          onClick={() => {
            const fromField = list.clickFromField();
            const fromLabel = fromLabelClick.current;
            fromLabelClick.current = false;
            if (list.open || (sheet ? fromLabel : !fromField)) return;
            list.openList();
          }}
          onBlur={() => {
            if (sheet && list.open) return;
            list.close();
            picker.setQuery("");
          }}
        />
      </span>
      {value.length > 0 && (
        <span id={chosenId} className="visually-hidden">
          Gewählt: {value.join(", ")}. Rücktaste entfernt den letzten.
        </span>
      )}
      <span role="status" className="visually-hidden">
        {picker.message}
      </span>
      {list.popup &&
        (sheet ? (
          <TagSheet picker={picker} title={fieldName} filter={filter}>
            {popup}
          </TagSheet>
        ) : (
          popup
        ))}
    </div>
  );
}

/** Zustand und Tasten des Felds; die Darstellung steht in `TagPicker` */
function useTagPicker({ tags, value, onChange, filter = false }: TagPickerProps) {
  const [query, setQuery] = useState("");
  /** Letzte Ansage für den Screenreader, auch bei geschlossener Liste (Backspace, ×) */
  const [message, setMessage] = useState("");
  const sheet = useSheet();
  const listId = useId();
  const sheetId = useId();
  const field = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { rows, create } = tagRows({ tags, value, query, filter });

  function toggle(name: string, created = false) {
    setMessage(toggleMessage(value, name, created));
    onChange(toggleTag(value, name));
    setQuery("");
  }

  const actions: OptionAction[] = create ? [{ key: "anlegen", label: `Tag „${create}“ anlegen`, icon: "plus", run: () => toggle(create, true) }] : [];
  const list = useComboboxList<TagRow>({
    sheet,
    value: query,
    onInput: setQuery,
    search: () => ({ hits: rows, total: rows.length }),
    // Kein Eintrag ist „der gewählte“: Sonst stünde nach dem Öffnen der erste mit Haken aktiv, und Enter wählte ihn ab
    describe: (row) => ({ key: row.key, label: row.name }),
    onPick: (row) => toggle(row.name),
    actions,
    freeText: false,
    commitOnTab: false,
    keepOpen: true,
    afterKey: undefined,
    onBlur: () => setQuery(""),
  });
  /** Passt kein Tag zum getippten Text, legt ihn an; wie Enter */
  const createTyped = () => {
    if (!create || list.options.length > 0) return false;
    toggle(create, true);
    return true;
  };

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    // Enter ohne passenden Treffer legt an; mit Treffern übernimmt Enter den aktiven wie in jeder Combobox
    if (event.key === "Enter" && createTyped()) {
      event.preventDefault();
      return;
    }
    if (event.key === "Backspace" && query === "" && value.length > 0 && !event.repeat) {
      event.preventDefault();
      const last = value.at(-1)!;
      setMessage(toggleMessage(value, last));
      onChange(value.slice(0, -1));
      return;
    }
    list.onKeyDown(event);
  }

  function remove(name: string) {
    setMessage(toggleMessage(value, name));
    onChange(toggleTag(value, name));
    field.current?.focus();
  }

  const controls = list.expanded
    ? [list.options.length > 0 && listId, list.visibleActions.length > 0 && actionsId(listId)].filter(Boolean).join(" ")
    : undefined;
  const activeId = list.expanded && list.active >= 0 ? optionId(listId, list.active) : undefined;
  const problem = filter ? null : createProblem(query);
  return { query, setQuery, message, sheet, listId, sheetId, field, searchRef, rows, create, list, onKey, remove, createTyped, controls, activeId, problem };
}

type Picker = ReturnType<typeof useTagPicker>;

/** Die gewählten Tags im Feld, je mit ×; eigene Hülle (display: contents), sonst hinge der Abgleich die Eingabe um und sie verlöre den Fokus */
function TagPills({ value, disabled, remove }: { value: readonly string[]; disabled: boolean; remove: (name: string) => void }) {
  return (
    <span className="tag-picker-pills">
      {value.map((name) => (
        <span key={name.toLowerCase()} className="tag-pill">
          <span className="tag-pill-text">{name}</span>
          {!disabled && (
            <button type="button" className="tag-pill-remove" aria-label={`Tag ${name} entfernen`} tabIndex={-1} onClick={() => remove(name)}>
              <Icon name="close" size={12} />
            </button>
          )}
        </span>
      ))}
    </span>
  );
}

/** Blatt am Handy: Suche oben, Liste mit Haken, „Fertig“ unten; „Fertig“ legt einen getippten Tag an wie Enter */
function TagSheet({ picker, title, filter, children }: { picker: Picker; title: string; filter: boolean; children: ReactNode }) {
  const { list } = picker;
  return (
    <OptionSheet
      id={picker.sheetId}
      title={title}
      withSearch
      header={
        <input
          ref={picker.searchRef}
          type="text"
          inputMode="search"
          role="combobox"
          className="option-sheet-search"
          aria-label={`${title} suchen`}
          aria-autocomplete="list"
          aria-expanded={picker.controls !== undefined}
          aria-controls={picker.controls}
          aria-activedescendant={picker.activeId}
          autoComplete="off"
          enterKeyHint="done"
          value={picker.query}
          placeholder={filter ? "Suchen" : "Suchen oder neu anlegen"}
          onChange={list.onType}
          onKeyDown={picker.onKey}
        />
      }
      footer={
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            picker.createTyped();
            list.close();
          }}
        >
          Fertig
        </button>
      }
      initialFocus={picker.searchRef}
      returnFocus={picker.field}
      onClose={list.cancel}
    >
      {children}
    </OptionSheet>
  );
}

/** Steht statt der Liste, wenn kein Tag passt */
function EmptyNote({ filter, problem, create, anyTags }: { filter: boolean; problem: string | null; create: string | null; anyTags: boolean }) {
  if (problem) return <p className="combobox-note">{problem}</p>;
  // Die Fußzeile bietet das Anlegen an; ein Satz darüber wiederholte sie nur
  if (create) return null;
  if (filter) return <p className="combobox-note">Kein Tag passt.</p>;
  return <p className="combobox-note">{anyTags ? "Kein Tag passt." : "Noch keine Tags. Tippe einen Namen, um einen anzulegen."}</p>;
}
