import { positionNumbers } from "@haben/core";
import { fehlendePflichtfelder, ohnePflichtwerte, pflichtfelderDer } from "../../../lib/pflichtfelder.ts";
import type { Db, Tx } from "../../db/index.ts";
import { activeArticlesByNumber } from "../stammdaten/index.ts";

// Pflichtfelder der Artikel an den Positionen einer Rechnung (#1142); was sie sind und wo ihre Werte stehen: lib/pflichtfelder.ts

type Position = { itemNumber?: string | null; description: string; detail?: string | null };

const artikelDer = (q: Db | Tx, lines: readonly Position[]) =>
  activeArticlesByNumber(
    q,
    lines.map((line) => line.itemNumber?.trim() ?? ""),
  );

/** Fehlende Pflichtfelder je Position, mit deren Nummer wie auf dem Blatt; leere Liste = nichts */
export async function pflichtfeldIssues(
  q: Db | Tx,
  lines: readonly (Position & Parameters<typeof positionNumbers>[0][number])[],
  groupedNumbering: boolean,
): Promise<string[]> {
  const articles = await artikelDer(q, lines);
  if (articles.length === 0) return [];
  const nummern = positionNumbers(lines, groupedNumbering);
  return lines.flatMap((line, i) => fehlendePflichtfelder(line, articles).map((feld) => `Position ${nummern[i]} („${line.description}“): ${feld} fehlt`));
}

/** Positionen ohne die Werte der Pflichtfelder, für die Kopie einer Rechnung: Die nächste Leistung hat ihre eigenen */
export async function ohneWertePflichtfelder<L extends Position & { detail: string }>(q: Db | Tx, lines: L[]): Promise<L[]> {
  const articles = await artikelDer(q, lines);
  return lines.map((line) => ({ ...line, detail: ohnePflichtwerte(line.detail, pflichtfelderDer(line, articles)) }));
}
