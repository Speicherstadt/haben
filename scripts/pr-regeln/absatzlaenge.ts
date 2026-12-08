import type { Report } from "./regel.ts";

/*
 * Ein Absatz oder Listenpunkt in docs/ über ABSATZ_WOERTER ist eine Textwand (docs/entwicklung.md, Befehle,
 * „Kurz halten“). Viele alte Seiten haben solche Absätze; der Hinweis nennt nur die, die ein Pull Request neu
 * schreibt oder ändert. Wer einen langen Absatz anfasst, kürzt ihn oder macht eine Liste oder Tabelle daraus.
 */

export const ABSATZ_WOERTER = 100;

/** Prosa-Blöcke einer Markdown-Seite: Absätze und einzelne Listenpunkte, ohne Front Matter, Code, Tabellen, Überschriften und HTML */
export function absaetze(markdown: string): string[] {
  const zeilen = markdown.replace(/^---\n[\s\S]*?\n---\n/, "").split("\n");
  const bloecke: string[] = [];
  let block: string[] = [];
  let imCode = false;
  const schliessen = () => {
    if (block.length > 0) bloecke.push(block.join(" ").replace(/\s+/g, " ").trim());
    block = [];
  };
  for (const zeile of zeilen) {
    // Zitatzeichen zuerst weg, damit Hinweiskästen an leeren Zeilen und Listenpunkten trennen wie außerhalb
    const ohneEinzug = zeile.replace(/^\s*(>\s*)*/, "").trim();
    if (/^(```|~~~)/.test(ohneEinzug)) {
      schliessen();
      imCode = !imCode;
      continue;
    }
    if (imCode) continue;
    if (ohneEinzug === "" || /^(#|\||<)/.test(ohneEinzug)) {
      schliessen();
      continue;
    }
    // Ein neuer Listenpunkt beginnt einen neuen Block; Folgezeilen gehören zum Punkt davor
    if (/^([-*+]|\d+\.) /.test(ohneEinzug)) schliessen();
    block.push(ohneEinzug);
  }
  schliessen();
  return bloecke.filter(Boolean);
}

const woerter = (text: string) => text.split(" ").filter(Boolean).length;

/**
 * Hinweis auf Absätze über der Grenze in Seiten unter docs/ (ohne ADRs), die es vorher nicht wortgleich gab.
 * `before` ist null bei einer neuen Seite.
 */
export function absatzHinweise(changes: { file: string; before: string | null; after: string }[]): Report[] {
  return changes
    .filter(({ file }) => /^docs\/[^/]+\.md$/.test(file))
    .flatMap(({ file, before, after }) => {
      const alt = new Set(before === null ? [] : absaetze(before));
      return absaetze(after)
        .filter((text) => woerter(text) > ABSATZ_WOERTER && !alt.has(text))
        .map(
          (text): Report => ({
            level: "warning",
            message: `${file}: Absatz mit ${woerter(text)} Wörtern („${text.split(" ").slice(0, 8).join(" ")} …“), mehr als ${ABSATZ_WOERTER}: kürzen oder als Liste oder Tabelle (docs/entwicklung.md, Befehle, „Kurz halten“).`,
          }),
        );
    });
}
