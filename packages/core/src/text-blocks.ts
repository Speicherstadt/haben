import { appendTextRun, type FormattedTextRun, LIST_LINE, parseTextFormatting } from "./text-format.ts";
import { runsBetween } from "./text-runs.ts";

/** Ein Punkt einer Liste: das fertige Zeichen (• oder die getippte Nummer mit Punkt) und der Text dahinter */
export interface TextListItem {
  marker: string;
  runs: FormattedTextRun[];
}

/** Absatz (Zeilen und Leerzeilen wie getippt) oder Liste aus aufeinanderfolgenden Listenzeilen einer Art */
export type TextBlock = { kind: "paragraph"; runs: FormattedTextRun[] } | { kind: "list"; ordered: boolean; items: TextListItem[] };

/** Abschnitte je Zeile; der Umbruch bleibt am Ende seiner Zeile, mit der Auszeichnung, in der er steht */
function lineRuns(runs: readonly FormattedTextRun[]): FormattedTextRun[][] {
  const lines: FormattedTextRun[][] = [[]];
  for (const run of runs) {
    for (const part of run.text.split(/(?<=\n)/)) {
      appendTextRun(lines.at(-1)!, { ...run, text: part });
      if (part.endsWith("\n")) lines.push([]);
    }
  }
  return lines;
}

/** Abschnitte ohne die ersten `from` Zeichen und ohne einen Umbruch am Ende */
function sliceRuns(runs: readonly FormattedTextRun[], from: number): FormattedTextRun[] {
  const result = runsBetween(runs, from, Number.POSITIVE_INFINITY);
  const last = result.at(-1);
  if (last?.text.endsWith("\n")) {
    last.text = last.text.slice(0, -1);
    if (!last.text) result.pop();
  }
  return result;
}

/**
 * Belegtext in Absätze und Listen (#1977): `- ` und `* ` am Zeilenanfang ergeben eine Aufzählung, `1. ` eine nummerierte
 * Liste mit der getippten Nummer. Ein Wechsel der Art oder eine andere Zeile beendet die Liste. Die Auszeichnung liest
 * parseTextFormatting einmal über den ganzen Text, wie für das XML; sie reicht also wie bisher über Zeilen, auch über die
 * Grenze zwischen Absatz und Liste. Das Zeichen eines Punkts ist dort Text (am Zeilenanfang öffnet nichts) und fällt
 * weg. Zwischen zwei Blöcken steht ein Zeilenumbruch; Leerzeilen bleiben im Absatz.
 */
export function parseTextBlocks(text: string): TextBlock[] {
  if (!text) return [];
  const runs = parseTextFormatting(text);
  const raw = text.split("\n");
  // Ohne Liste genau die Abschnitte wie bisher
  if (!raw.some((line) => LIST_LINE.test(line))) return [{ kind: "paragraph", runs }];
  const lines = lineRuns(runs);
  const blocks: TextBlock[] = [];
  raw.forEach((line, index) => {
    const match = LIST_LINE.exec(line);
    const last = blocks.at(-1);
    if (!match) {
      // Ein Absatz am Ende ist offen: Bis zur nächsten Listenzeile kommen die Zeilen dazu, samt Umbruch
      const paragraph = last?.kind === "paragraph" ? last : { kind: "paragraph" as const, runs: [] };
      if (paragraph !== last) blocks.push(paragraph);
      for (const run of lines[index]!) appendTextRun(paragraph.runs, run);
      return;
    }
    const ordered = match[2] !== undefined;
    const item = { marker: ordered ? `${match[2]}.` : "•", runs: sliceRuns(lines[index]!, match[0].length) };
    if (last?.kind === "list" && last.ordered === ordered) last.items.push(item);
    else blocks.push({ kind: "list", ordered, items: [item] });
  });
  // Erst fertig gelesen verliert ein Absatz den Umbruch an seinem Ende
  return blocks.map((block) => (block.kind === "paragraph" ? { kind: "paragraph", runs: sliceRuns(block.runs, 0) } : block));
}
