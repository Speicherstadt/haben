import { type KeyboardEvent, type MouseEvent, useId, useRef, useState } from "react";
import { createProblem, type TagChoice, type TagRow, tagRows, toggleMessage, toggleTag } from "../lib/tag-picker.ts";
import { useComboboxList } from "../lib/use-combobox-list.ts";
import { useLabelClick } from "../lib/use-label-click.ts";
import { Icon } from "./Icon.tsx";
import { fieldNameOf, OptionSheet, useSheet } from "./OptionSheet.tsx";
import { actionsId, type OptionAction, OptionList, optionId } from "./OptionList.tsx";

export type { TagChoice } from "../lib/tag-picker.ts";

/**
 * Feld für mehrere Tags (#2377, DESIGN.md › Tags): Die gewählten stehen als Pillen vor der Einfügemarke, jede mit ×; das
 * Feld wächst in die Höhe. Getippt wird ein Suchtext, die Liste darunter (`OptionList`, Mehrfachauswahl mit Haken) schaltet
 * mit Klick oder Enter an und aus, bleibt offen und leert den Suchtext. Passt kein Tag, legt Enter ihn an (Ausnahme von der
 * Regel der Fußzeile), ebenso „Tag „…“ anlegen“ in der Fußzeile; angelegt wird er erst mit dem Speichern des Formulars.
 * Backspace im leeren Suchtext entfernt die letzte Pille. Am Handy öffnet das Feld ein Blatt mit Suche, Haken und „Fertig“.
 *
 * Im Filter (`filter`) wird nichts angelegt, die Liste zeigt nur Tags mit Einträgen, und ohne Wahl steht „Alle Tags“ da.
 */
export function TagPicker({
  id,
  label,
  tags,
  value,
  onChange,
  filter = false,
  placeholder,
  disabled = false,
  "aria-describedby": describedBy,
}: {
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
}) {
  const [query, setQuery] = useState("");
  /** Letzte Ansage für den Screenreader, auch bei geschlossener Liste (Backspace, ×) */
  const [message, setMessage] = useState("");
  const sheet = useSheet();
  const listId = useId();
  const sheetId = useId();
  const chosenId = useId();
  const field = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fromLabelClick = useLabelClick(id);
  const { rows, create } = tagRows({ tags, value, query, filter });
  const problem = filter ? null : createProblem(query);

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

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    // Enter ohne passenden Treffer legt an; mit Treffern übernimmt Enter den aktiven wie in jeder Combobox
    if (event.key === "Enter" && create && list.options.length === 0) {
      event.preventDefault();
      toggle(create, true);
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

  const { open, expanded, active } = list;
  const controls = expanded ? [list.options.length > 0 && listId, list.visibleActions.length > 0 && actionsId(listId)].filter(Boolean).join(" ") : undefined;
  const activeId = expanded && active >= 0 ? optionId(listId, active) : undefined;
  const shownPlaceholder = value.length > 0 ? undefined : (placeholder ?? (filter ? "Alle Tags" : "Tags wählen oder anlegen"));
  const fieldName = open ? fieldNameOf(id, label) : "";
  const describedByAll = [value.length > 0 && chosenId, describedBy].filter(Boolean).join(" ") || undefined;

  const popup = (
    <OptionList
      id={listId}
      label={`${fieldName || "Tags"} Einträge`}
      groups={[{ key: "tags", items: rows.map((row) => ({ key: row.key, label: row.name, selected: row.checked })) }]}
      active={active}
      keyboard={list.keyboard}
      onSelect={list.commit}
      checkmark
      multiselectable
      actions={list.visibleActions}
      onOutOfView={list.close}
      empty={<EmptyNote filter={filter} problem={problem} create={create} anyTags={tags.length > 0 || value.length > 0} />}
    />
  );

  return (
    // Ein Druck auf die Fläche neben den Pillen fokussiert die Eingabe und öffnet die Liste wie ein Klick ins Feld
    // biome-ignore lint/a11y/noStaticElementInteractions: nur für die Maus; die Tastatur erreicht die Eingabe selbst
    <div
      className={["tag-picker combobox", disabled && "disabled"].filter(Boolean).join(" ")}
      onMouseDown={(event: MouseEvent<HTMLDivElement>) => {
        if (disabled || event.target !== event.currentTarget) return;
        event.preventDefault();
        field.current?.focus();
        if (!open) list.openList();
      }}
    >
      {/* Eigene Hülle (display: contents): Wächst die Liste der Pillen, hängt der Abgleich sonst die Eingabe um, und sie
          verlöre den Fokus */}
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
      <span className="tag-picker-input">
        <input
          id={id}
          ref={field}
          role="combobox"
          aria-label={label}
          aria-autocomplete={sheet ? undefined : "list"}
          aria-haspopup={sheet ? "dialog" : undefined}
          aria-expanded={sheet ? open : expanded}
          aria-controls={sheet ? (open ? sheetId : undefined) : controls}
          aria-activedescendant={sheet ? undefined : activeId}
          aria-describedby={describedByAll}
          autoComplete="off"
          inputMode={sheet ? "none" : undefined}
          enterKeyHint={filter ? "search" : "enter"}
          value={sheet ? "" : query}
          placeholder={shownPlaceholder}
          disabled={disabled}
          onChange={list.onType}
          onKeyDown={sheet ? (event) => (event.key === "Backspace" ? onKey(event) : list.onSheetFieldKey(event)) : onKey}
          onMouseDown={list.pressedInField}
          onClick={() => {
            const fromField = list.clickFromField();
            const fromLabel = fromLabelClick.current;
            fromLabelClick.current = false;
            if (open || (sheet ? fromLabel : !fromField)) return;
            list.openList();
          }}
          onBlur={() => {
            if (sheet && open) return;
            list.close();
            setQuery("");
          }}
        />
      </span>
      {value.length > 0 && (
        <span id={chosenId} className="visually-hidden">
          Gewählt: {value.join(", ")}. Rücktaste entfernt den letzten.
        </span>
      )}
      <span role="status" className="visually-hidden">
        {message}
      </span>
      {list.popup &&
        (sheet ? (
          <OptionSheet
            id={sheetId}
            title={fieldName}
            withSearch
            header={
              <input
                ref={searchRef}
                type="text"
                inputMode="search"
                role="combobox"
                className="option-sheet-search"
                aria-label={`${fieldName} suchen`}
                aria-autocomplete="list"
                aria-expanded={controls !== undefined}
                aria-controls={controls}
                aria-activedescendant={activeId}
                autoComplete="off"
                enterKeyHint="done"
                value={query}
                placeholder={filter ? "Suchen" : "Suchen oder neu anlegen"}
                onChange={list.onType}
                onKeyDown={onKey}
              />
            }
            footer={
              <button type="button" className="btn btn-primary" onClick={list.close}>
                Fertig
              </button>
            }
            initialFocus={searchRef}
            returnFocus={field}
            onClose={list.cancel}
          >
            {popup}
          </OptionSheet>
        ) : (
          popup
        ))}
    </div>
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
