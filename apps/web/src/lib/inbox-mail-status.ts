import type { StatusEmphasis, StatusTone } from "../components/Status.tsx";
import type { InboxLogMail } from "../server/modules/belege/index.ts";

const FAILED = /^Verarbeitung fehlgeschlagen: /;

/** Wie eine abgerufene Mail im Protokoll heißt; `detail` nennt je übersprungenem Anhang den Grund, auch neben angelegten Belegen */
export function inboxMailStatus({ documentIds, skipped, duplicates, direction }: Pick<InboxLogMail, "documentIds" | "skipped" | "duplicates" | "direction">): {
  tone: StatusTone;
  emphasis?: StatusEmphasis;
  text: string;
  detail?: string;
} {
  const reasons = skipped.join("; ");
  const documents = documentIds.length;
  if (documents > 0) {
    const text = `${documents} ${documents === 1 ? "Beleg" : "Belege"}`;
    return skipped.length > 0 ? { tone: "warn", text: `${text}, ${skipped.length} übersprungen`, detail: reasons } : { tone: "ok", text };
  }
  // Aus dem Ausgangsordner entsteht kein Beleg: ohne Dublette und ohne Grund wartet jede Datei auf „Übernehmen“
  if (direction === "ausgang" && skipped.length === 0 && duplicates === 0) return { tone: "ok", text: "Zum Übernehmen" };
  if (FAILED.test(reasons)) return { tone: "danger", text: "Fehlgeschlagen", detail: reasons.replace(FAILED, "") };
  if (duplicates > 0) return { tone: "neutral", text: "Schon vorhanden", detail: reasons || undefined };
  return { tone: "neutral", text: "Übersprungen", detail: reasons || undefined };
}
