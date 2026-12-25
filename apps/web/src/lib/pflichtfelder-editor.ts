import type { ArticleOption } from "../components/ArticleCombobox.tsx";
import type { LineState } from "./editor-lines.ts";
import { beschreibungTeilen, fehlendePflichtfelder, ohnePflichtwerte, pflichtfelderDer } from "./pflichtfelder.ts";
import { duplizierePosition } from "./positionszeilen.ts";

// Pflichtfelder des Artikels (#1142) an den Positionen im Editor; ihre Werte stehen in `detail` (lib/pflichtfelder.ts)

/** Schlüssel eines Pflichtfelds der Position für useSubmitCheck; `feld` ist seine Stelle in `pflichtfelderDer` */
export const pflichtfeldSchluessel = (key: number, feld: number) => `pos-${key}-pflicht-${feld}`;

/** Fehler der Pflichtfelder aller Positionen, je Position und Feld ein Schlüssel; nötig erst zum Festschreiben */
export function pflichtfeldFehler(
  lines: readonly Pick<LineState, "key" | "itemNumber" | "description" | "detail">[],
  articles: readonly ArticleOption[],
  meldung = (name: string) => `${name} fehlt.`,
): Record<string, string | null> {
  return Object.fromEntries(
    lines.flatMap((line) => {
      const fehlend = fehlendePflichtfelder(line, articles);
      return pflichtfelderDer(line, articles).map((name, i) => [pflichtfeldSchluessel(line.key, i), fehlend.includes(name) ? meldung(name) : null]);
    }),
  );
}

/** Kopie einer Position ohne die Werte der Pflichtfelder: Das zweite Gerät hat seine eigene Seriennummer */
export function duplizierePositionOhneWerte(lines: LineState[], key: number, neuerKey: number, articles: readonly ArticleOption[]): LineState[] {
  return duplizierePosition(lines, key, neuerKey).map((line) =>
    line.key === neuerKey ? { ...line, detail: ohnePflichtwerte(line.detail, pflichtfelderDer(line, articles)) } : line,
  );
}

/** Texte und Pflichtfelder für einen neuen Artikel aus einer Position: Die Seriennummer dieses einen Geräts gehört nicht in den Katalog */
export function artikelAusPosition(line: Pick<LineState, "itemNumber" | "description" | "detail">, articles: readonly ArticleOption[]) {
  const requiredFields = pflichtfelderDer(line, articles);
  return { detail: beschreibungTeilen(line.detail, requiredFields).text, requiredFields };
}
