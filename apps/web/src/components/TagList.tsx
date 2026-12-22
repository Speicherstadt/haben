import { sortTags } from "@haben/core";
import { tagsInRow } from "../lib/tag-picker.ts";

/**
 * Tags zum Lesen (#2377, DESIGN.md › Tags): Pillen mit Haarlinie wie das Merkmal, aber in `--ink`, denn ein Tag ist ein
 * Wert, den man selbst vergeben hat. In Zeilen einer Liste (`row`) höchstens drei, dahinter „+n“; der Screenreader hört
 * dort alle Namen. Ohne Tags zeichnet sie nichts.
 */
export function TagList({ tags, row = false }: { tags: readonly { id: string; name: string }[]; row?: boolean }) {
  if (tags.length === 0) return null;
  const { shown, more } = row ? tagsInRow(tags) : { shown: sortTags(tags), more: [] };
  return (
    <ul className={row ? "tag-list tag-list-row" : "tag-list"} aria-label="Tags">
      {shown.map((tag) => (
        <li key={tag.id} className="tag-pill">
          <span className="tag-pill-text">{tag.name}</span>
        </li>
      ))}
      {more.length > 0 && (
        <li className="tag-more">
          <span aria-hidden="true">+{more.length}</span>
          <span className="visually-hidden">und {more.map((tag) => tag.name).join(", ")}</span>
        </li>
      )}
    </ul>
  );
}
