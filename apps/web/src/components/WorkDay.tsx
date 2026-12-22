import { formatTimeRange } from "@haben/core";
import { formatDate } from "../lib/format.ts";

/** Zelle „Tag“ eines Zeiteintrags: der Arbeitstag, bei Einträgen mit Von und Bis darunter die Uhrzeit (#2572) */
export function WorkDay({ entry }: { entry: { workedOn: string; startMinute?: number | null; endMinute?: number | null } }) {
  const zeit = formatTimeRange(entry.startMinute, entry.endMinute);
  return (
    <div>
      {formatDate(entry.workedOn)}
      {zeit && <div className="small muted">{zeit}</div>}
    </div>
  );
}
