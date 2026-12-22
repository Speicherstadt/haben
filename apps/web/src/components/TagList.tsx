import { sortTags } from "@haben/core";
import { tagsInRow } from "../lib/tag-picker.ts";

/**
 * Tags zum Lesen (#2377, DESIGN.md › Tags): Pillen mit Haarlinie wie das Merkmal, aber in `--ink`, denn ein Tag ist ein
 * Wert, den man selbst vergeben hat. In Zeilen einer Liste (`row`) höchstens drei, dahinter „+n“; der Screenreader hört
 * dort alle Namen. Ohne Tags zeichnet sie nichts.
 *
 * Die Zeile einer Liste ist ein Link, und sein Name entsteht aus dem Text: Ein `aria-label` an der Liste nähme dort die
 * Namen der Tags weg („Nordwerk GmbH Tags“), und aus den Pillen setzte der Browser sie ohne Trenner zusammen („Hamburg
 * Messe 2026“). Deshalb hört der Screenreader dort einen versteckten Satz, die Pillen sind nur zu sehen.
 */
export function TagList({ tags, row = false }: { tags: readonly { id: string; name: string }[]; row?: boolean }) {
  if (tags.length === 0) return null;
  const { shown, more } = row ? tagsInRow(tags) : { shown: sortTags(tags), more: [] };
  return (
    <>
      {row && <span className="visually-hidden"> Tags: {[...shown, ...more].map((tag) => tag.name).join(", ")} </span>}
      <ul className={row ? "tag-list tag-list-row" : "tag-list"} aria-label={row ? undefined : "Tags"} aria-hidden={row || undefined}>
        {shown.map((tag) => (
          <li key={tag.id} className="tag-pill">
            <span className="tag-pill-text">{tag.name}</span>
          </li>
        ))}
        {more.length > 0 && <li className="tag-more">+{more.length}</li>}
      </ul>
    </>
  );
}
