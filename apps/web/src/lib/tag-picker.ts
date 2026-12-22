import { findTag, sameTag, searchTags, sortTags, tagKey, tagName, tagNameProblem } from "@haben/core";

/*
 * Logik des Tag-Felds (`TagPicker`) ohne React: was die Liste zeigt, was Klick, Enter und Backspace mit der Wahl machen und
 * was der Screenreader dazu hört. Die Wahl sind Namen, nicht ids: Ein neuer Tag entsteht erst beim Speichern (#2377).
 */

/** Ein vorhandener Tag; `uses` zählt seine Zuordnungen und entscheidet im Filter, ob er dort steht */
export interface TagChoice {
  id: string;
  name: string;
  uses?: number;
}

/** Ein Eintrag der Liste: vorhandener Tag oder einer, der nur in der Wahl steht (neu getippt, noch nicht gespeichert) */
export interface TagRow {
  key: string;
  name: string;
  checked: boolean;
}

/**
 * Die Zeilen der Liste zum Suchtext und der Name, den „Tag „…“ anlegen“ anbieten würde. Gewählte neue Tags stehen mit in
 * der Liste, damit man sie dort wieder abwählen kann. Im Filter fehlen Tags ohne Zuordnung, außer sie sind gewählt, und
 * angelegt wird nichts. Ein Treffer, der genau so heißt, steht vorn: Enter nimmt ihn, statt einen zweiten anzulegen.
 */
export function tagRows({ tags, value, query, filter = false }: { tags: readonly TagChoice[]; value: readonly string[]; query: string; filter?: boolean }): {
  rows: TagRow[];
  create: string | null;
} {
  const checked = (name: string) => value.some((chosen) => sameTag(chosen, name));
  const known = tags.filter((tag) => !filter || (tag.uses ?? 0) > 0 || checked(tag.name));
  const unsaved = value.filter((name) => !findTag(tags, name)).map((name) => ({ id: `neu:${name.toLowerCase()}`, name }));
  const hits = searchTags([...known, ...unsaved], query);
  const exact = hits.findIndex((tag) => sameTag(tag.name, query));
  const ordered = exact > 0 ? [hits[exact]!, ...hits.slice(0, exact), ...hits.slice(exact + 1)] : hits;
  const name = tagName(query);
  const create = !filter && name !== "" && exact < 0 && tagNameProblem(name) === null ? name : null;
  return { rows: ordered.map((tag) => ({ key: tag.id, name: tag.name, checked: checked(tag.name) })), create };
}

/** Warum der Suchtext kein Tag werden kann, etwa zu lang oder mit Komma; null, wenn er geht oder leer ist */
export function createProblem(query: string): string | null {
  const name = tagName(query);
  return name === "" ? null : tagNameProblem(name);
}

/** Schaltet einen Tag an oder aus; neu gewählte stehen hinten, so bleibt die Reihenfolge der Pillen beim Tippen ruhig */
export function toggleTag(value: readonly string[], name: string): string[] {
  return value.some((chosen) => sameTag(chosen, name)) ? value.filter((chosen) => !sameTag(chosen, name)) : [...value, tagName(name)];
}

/** Ohne den Tag; Groß- und Kleinschreibung zählt nicht */
export const removeTag = (value: readonly string[], name: string) => value.filter((chosen) => !sameTag(chosen, name));

/** Was der Screenreader nach dem Wählen, Abwählen oder Anlegen hört */
export function toggleMessage(value: readonly string[], name: string, created = false): string {
  if (created) return `Tag „${tagName(name)}“ neu, ausgewählt`;
  return value.some((chosen) => sameTag(chosen, name)) ? `Tag „${name}“ entfernt` : `Tag „${name}“ ausgewählt`;
}

/** Wie viele Pillen eine Zeile einer Liste zeigt; der Rest steht als „+n“ dahinter */
/** Dieselben Tags, egal in welcher Reihenfolge und Schreibweise: Das Formular schickt dann nichts mit */
export function sameTagSet(a: readonly string[], b: readonly string[]): boolean {
  const keys = (names: readonly string[]) => [...new Set(names.map(tagKey))].sort();
  return JSON.stringify(keys(a)) === JSON.stringify(keys(b));
}

export const TAGS_IN_ROW = 3;

/** Die ersten Tags einer Zeile von A bis Z und wie viele dahinter noch kommen */
export function tagsInRow<T extends { id: string; name: string }>(tags: readonly T[], max = TAGS_IN_ROW): { shown: T[]; more: T[] } {
  const sorted = sortTags(tags);
  // „+1“ nähme so viel Platz wie die Pille selbst
  if (sorted.length <= max + 1) return { shown: sorted, more: [] };
  return { shown: sorted.slice(0, max), more: sorted.slice(max) };
}

/** Die ids zu den gewählten Namen, etwa für den Filter in der Adresse; unbekannte Namen fallen weg */
export const tagIds = (tags: readonly TagChoice[], names: readonly string[]) => names.flatMap((name) => findTag(tags, name)?.id ?? []);

/** Die Namen zu ids aus der Adresse; unbekannte ids (gelöschter Tag) fallen weg */
export const tagNames = (tags: readonly TagChoice[], ids: readonly string[]) => ids.flatMap((id) => tags.find((tag) => tag.id === id)?.name ?? []);
