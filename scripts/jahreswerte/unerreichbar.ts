/*
 * Normen, die zwei Läufe hintereinander nicht abrufbar waren (#2329). Eine Quelle, die einmal nicht antwortet, ist nur
 * eine Warnung; bleibt eine Norm aber auch im nächsten Lauf unerreichbar, bemerkt der Workflow seit dem vorigen Lauf
 * keine Änderung an ihr. Dann entsteht ein Issue mit fester Kennung. Welche Normen der vorige Lauf nicht erreicht hat, steht
 * in seinem Artefakt `jahreswerte-stand` (stand.json); der Workflow lädt es vor dem Lauf herunter.
 */
import type { Befund } from "./abruf.ts";
import { DOKU_NORMEN, type Norm } from "./normen.ts";

export const SCHLUESSEL = "normen-unerreichbar";
const DOKU_ENTWICKLUNG = "https://haben.app/entwicklung-jahreswerte.html#jahreswerte";
const VERSION = 1;

/** Inhalt von stand.json für den nächsten Lauf */
export const schreibeStand = (nichtErreichbar: readonly string[]): string =>
  `${JSON.stringify({ version: VERSION, normenUnerreichbar: nichtErreichbar }, null, 2)}\n`;

/** Die Kennungen aus stand.json des vorigen Laufs; fehlt die Datei oder passt sie nicht, gilt: keine */
export function leseStand(inhalt: string | null): string[] {
  if (inhalt === null) return [];
  try {
    const stand = JSON.parse(inhalt) as { version?: unknown; normenUnerreichbar?: unknown };
    const ids = stand.normenUnerreichbar;
    if (stand.version !== VERSION || !Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return [];
    return ids;
  } catch {
    return [];
  }
}

/** Befund für die Normen, die in diesem und im vorigen Lauf nicht abrufbar waren; null, wenn es keine gibt */
export function unerreichbarBefund(vorher: readonly string[], jetzt: readonly string[], normen: readonly Norm[]): Befund | null {
  const beide = normen.filter((n) => jetzt.includes(n.id) && vorher.includes(n.id));
  if (beide.length === 0) return null;
  const anzahl = beide.length === 1 ? "1 Norm" : `${beide.length} Normen`;
  return {
    schluessel: SCHLUESSEL,
    titel: `${anzahl} seit zwei Läufen nicht geprüft (gesetze-im-internet.de oder Spiegel nicht erreichbar)`,
    // Ohne Datum und Grund der Warnung: Sonst bekäme das Issue bei jedem Lauf einen Kommentar
    text: [
      "Diese Normen aus `scripts/jahreswerte/normen.json` waren in diesem und im vorigen Lauf nicht abrufbar. Solange das so bleibt, bemerkt der Workflow nicht, wenn sich ihr Text ändert:",
      "",
      ...beide.map((n) => `- ${n.norm}: ${n.url}`),
      "",
      `Den Grund nennen die Warnungen im Log; was über die Ursache bekannt ist, steht in [Entwicklung, „Jahreswerte“](${DOKU_ENTWICKLUNG}).`,
      "",
      `Zu tun, bis ein Lauf die Normen wieder erreicht: erst den Grund in den Warnungen und den Spiegel ansehen, dann die Normen auf dem eigenen Rechner mit \`bun scripts/jahreswerte/pruefen.ts --trocken\` prüfen und einen Befund \`norm-<id>\` nachziehen, beides nach [Skill jahreswerte, „Normen“](${DOKU_NORMEN}). Wieder erreichbar: Issue schließen.`,
    ].join("\n"),
  };
}
