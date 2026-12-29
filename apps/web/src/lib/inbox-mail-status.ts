import type { StatusTone } from "../components/Status.tsx";
import type { InboxLogMail } from "../server/modules/belege/index.ts";

const FAILED = /^Verarbeitung fehlgeschlagen: /;
/** So steht eine Mail ohne Anhang im Protokoll: Hier fehlt nichts */
const NO_ATTACHMENTS = "keine Anhänge";

/** Wie eine abgerufene Mail im Protokoll heißt; `reasons` nennt je übersprungenem Anhang den Grund, auch neben angelegten Belegen */
export function inboxMailStatus({ documentIds, skipped, duplicates, direction }: Pick<InboxLogMail, "documentIds" | "skipped" | "duplicates" | "direction">): {
  tone: StatusTone;
  text: string;
  detail?: string;
  reasons: string[];
} {
  const documents = documentIds.length;
  if (documents > 0) {
    const text = `${documents} ${documents === 1 ? "Beleg" : "Belege"}`;
    return skipped.length > 0 ? { tone: "warn", text, detail: "Rest übersprungen", reasons: skipped } : { tone: "ok", text, reasons: [] };
  }
  // Aus dem Ausgangsordner entsteht kein Beleg: ohne Dublette und ohne Grund wartet jede Datei auf „Übernehmen“
  if (direction === "ausgang" && skipped.length === 0 && duplicates === 0) return { tone: "ok", text: "Zum Übernehmen", reasons: [] };
  if (FAILED.test(skipped[0] ?? "")) return { tone: "danger", text: "Fehlgeschlagen", reasons: skipped.map((reason) => reason.replace(FAILED, "")) };
  if (duplicates > 0) return { tone: "neutral", text: "Schon vorhanden", reasons: skipped };
  return { tone: skipped[0] === NO_ATTACHMENTS ? "neutral" : "warn", text: "Übersprungen", reasons: skipped };
}
