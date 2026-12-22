import type { MultiChange } from "../lib/multi-combobox.ts";
import { createProblem, newTag, type TagChoice, tagEntry, tagHits } from "../lib/tag-combobox.ts";
import { MultiCombobox, type MultiTexts } from "./MultiCombobox.tsx";

export type { TagChoice } from "../lib/tag-combobox.ts";

const ANNOUNCE: Record<MultiChange, string> = { added: "ausgewählt", removed: "entfernt", created: "neu, ausgewählt" };

const TEXTS: MultiTexts = {
  name: "Tags",
  create: (label) => `Tag „${label}“ anlegen`,
  remove: (label) => `Tag ${label} entfernen`,
  announce: (label, change) => `Tag „${label}“ ${ANNOUNCE[change]}`,
};

/**
 * Tags wählen (#2377, DESIGN.md › Tags), auf `MultiCombobox`: die Regeln für Namen und die Texte. Passt kein Tag, legt Enter
 * ihn an; gespeichert wird er erst mit dem Formular, deshalb sind die Tags nach außen Namen.
 *
 * Im Filter (`filter`) wird nichts angelegt, die Liste zeigt nur Tags mit Einträgen, und ohne Wahl steht „Alle Tags“ da.
 */
export function TagCombobox({
  tags,
  value,
  onChange,
  filter = false,
  ...field
}: {
  id?: string;
  "aria-describedby"?: string | undefined;
  /** Vorhandene Tags; im Filter mit `uses` */
  tags: readonly TagChoice[];
  /** Gewählte Tags als Namen */
  value: readonly string[];
  onChange: (names: string[]) => void;
  filter?: boolean;
}) {
  const noHits = (query: string) => {
    if (filter || tags.length > 0 || value.length > 0) return "Kein Tag passt.";
    return query === "" ? "Noch keine Tags. Tippe einen Namen, um einen anzulegen." : "Kein Tag passt.";
  };
  return (
    <MultiCombobox
      {...field}
      texts={TEXTS}
      placeholder={filter ? "Alle Tags" : "Tags wählen oder anlegen"}
      value={value.map((name) => tagEntry(tags, name))}
      onChange={(entries) => onChange(entries.map((entry) => entry.label))}
      search={(query) => tagHits({ tags, value, query, filter })}
      createEntry={filter ? undefined : (query) => newTag({ tags, value, query })}
      noHits={(query) => (filter ? null : createProblem(query)) ?? noHits(query)}
    />
  );
}
