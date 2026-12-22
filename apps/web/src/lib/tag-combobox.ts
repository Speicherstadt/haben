import { findTag, sameTag, searchTags, sortTags, tagKey, tagName, tagNameProblem } from "@haben/core";
import type { MultiEntry } from "./multi-combobox.ts";

/*
 * Tags im Feld (`TagCombobox`), in der Adresse und in einer Listenzeile, ohne React. Die Wahl nach außen sind Namen, nicht
 * ids: Ein neuer Tag entsteht erst beim Speichern (#2377).
 */

/** Ein vorhandener Tag; `uses` zählt seine Zuordnungen und entscheidet im Filter, ob er dort steht */
export interface TagChoice {
  id: string;
  name: string;
  uses?: number;
}

/**
 * Der vorhandene Tag zu einem Namen, zuerst genau so geschrieben: Postgres hält „ΟΔΟΣ“ und „οδος“ auseinander, JavaScript
 * schreibt beide gleich klein.
 */
const tagNamed = (tags: readonly TagChoice[], name: string) => tags.find((tag) => tag.name === name) ?? findTag(tags, name);

/** Der Eintrag im Feld zu einem gewählten Namen; ein neuer, noch nicht gespeicherter Tag hat keine id */
export const tagEntry = (tags: readonly TagChoice[], name: string): MultiEntry => ({ key: tagNamed(tags, name)?.id ?? `neu:${tagKey(name)}`, label: name });

interface TagSearch {
  tags: readonly TagChoice[];
  value: readonly string[];
  query: string;
  filter?: boolean;
}

/**
 * Die Tags zum Suchtext. Gewählte neue stehen mit in der Liste, damit man sie dort wieder abwählen kann. Im Filter fehlen
 * Tags ohne Zuordnung, außer sie sind gewählt. Ein Treffer, der genau so heißt, steht vorn: Enter nimmt ihn, statt einen
 * zweiten anzulegen.
 */
export function tagHits({ tags, value, query, filter = false }: TagSearch): MultiEntry[] {
  const chosen = value.map((name) => tagEntry(tags, name));
  const known = tags.filter((tag) => !filter || (tag.uses ?? 0) > 0 || chosen.some((entry) => entry.key === tag.id));
  const unsaved = chosen.filter((entry) => !tags.some((tag) => tag.id === entry.key)).map(({ key, label }) => ({ id: key, name: label }));
  const hits = searchTags([...known, ...unsaved], query);
  const same = hits.findIndex((tag) => tag.name === tagName(query));
  const exact = same >= 0 ? same : hits.findIndex((tag) => sameTag(tag.name, query));
  const ordered = exact > 0 ? [hits[exact]!, ...hits.slice(0, exact), ...hits.slice(exact + 1)] : hits;
  return ordered.map((tag) => ({ key: tag.id, label: tag.name }));
}

/** Der neue Tag, den „Tag „…“ anlegen“ anbietet; null, wenn es ihn schon gibt oder der Name nicht geht */
export function newTag({ tags, value, query }: Omit<TagSearch, "filter">): MultiEntry | null {
  const name = tagName(query);
  if (name === "" || tagNameProblem(name) !== null || findTag(tags, name) || value.some((chosen) => sameTag(chosen, name))) return null;
  return tagEntry(tags, name);
}

/** Warum der Suchtext kein Tag werden kann, etwa zu lang oder mit Komma; null, wenn er geht oder leer ist */
export function createProblem(query: string): string | null {
  const name = tagName(query);
  return name === "" ? null : tagNameProblem(name);
}

/** Dieselben Tags, egal in welcher Reihenfolge: Das Formular schickt dann nichts mit */
export function sameTagSet(a: readonly string[], b: readonly string[]): boolean {
  const names = (list: readonly string[]) => [...new Set(list)].sort();
  return JSON.stringify(names(a)) === JSON.stringify(names(b));
}

/** Wie viele Pillen eine Zeile einer Liste zeigt; der Rest steht als „+n“ dahinter */
export const TAGS_IN_ROW = 3;

/** Die ersten Tags einer Zeile von A bis Z und wie viele dahinter noch kommen */
export function tagsInRow<T extends { id: string; name: string }>(tags: readonly T[], max = TAGS_IN_ROW): { shown: T[]; more: T[] } {
  const sorted = sortTags(tags);
  // „+1“ nähme so viel Platz wie die Pille selbst
  if (sorted.length <= max + 1) return { shown: sorted, more: [] };
  return { shown: sorted.slice(0, max), more: sorted.slice(max) };
}

/** Die ids zu den gewählten Namen, etwa für den Filter in der Adresse; unbekannte Namen fallen weg */
export const tagIds = (tags: readonly TagChoice[], names: readonly string[]) => names.flatMap((name) => tagNamed(tags, name)?.id ?? []);

/** Die Namen zu ids aus der Adresse; unbekannte ids (gelöschter Tag) fallen weg */
export const tagNames = (tags: readonly TagChoice[], ids: readonly string[]) => ids.flatMap((id) => tags.find((tag) => tag.id === id)?.name ?? []);
