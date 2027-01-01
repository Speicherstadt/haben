import type { SevAsset } from "@haben/import";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { SevdeskError } from "./sevdesk-zugang.ts";

/*
 * Gespeichertes Anlagenverzeichnis aus sevDesk (sevdesk_list_snapshots, #3629): Schritt 4 liest es, wenn kein API-Token
 * hinterlegt ist (sevdesk-anlagen.ts).
 */

/**
 * Jüngstes Verzeichnis mit dem Zeitpunkt, zu dem es in sevDesk galt. Eine unveränderte Liste speichert Haben nicht noch
 * einmal, deshalb zählt der letzte Lauf, der sie bestätigt hat. Der Lauf der Liste selbst zählt immer mit: Sein Fortschritt
 * nennt sie erst kurz nach dem Speichern. Eine Abfrage, damit Liste und Zeitpunkt zusammengehören.
 */
export async function storedSevdeskAssets(): Promise<{ list: SevAsset[]; stand: string; standId: string | null }> {
  const [row] = await db.execute<{ raw: SevAsset[] | null; stand_id: string | null; stand: string }>(sql`
    with liste as (
      select id, raw, import_id from sevdesk_list_snapshots where endpoint = 'Asset' order by created_at desc, id desc limit 1
    )
    select (select raw from liste) as raw, (select id::text from liste) as stand_id,
      coalesce(progress->'sevdeskWeb'->>'erstellt', to_char(started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) as stand
    from lexoffice_imports
    where source = 'sevdesk' and (progress->'sevdeskLists' ? 'Asset' or id = (select import_id from liste))
    order by started_at desc limit 1`);
  if (!row) throw new SevdeskError(await missingReason());
  return { list: row.raw ?? [], stand: row.stand, standId: row.stand_id };
}

/** Warum es kein Verzeichnis gibt, nach dem letzten Lauf: noch nicht fertig, abgebrochen, von sevDesk abgelehnt oder nicht gesichert */
async function missingReason(): Promise<string> {
  const { lexofficeImports: runs } = schema;
  const [run] = await db
    .select({ status: runs.status, progress: runs.progress })
    .from(runs)
    .where(eq(runs.source, "sevdesk"))
    .orderBy(desc(runs.startedAt))
    .limit(1);
  if (!run) return "Zuerst den API-Token hinterlegen oder eine Sicherung aus der Web-Oberfläche hochladen.";
  if (run.status === "laeuft") return "Die Übernahme aus sevDesk läuft noch. Ruf die Anlagen ab, wenn sie fertig ist.";
  const refused = refusal(run.progress);
  if (refused)
    return `sevDesk hat das Anlagenverzeichnis nicht geliefert (${refused}). Ruf sevDesk später noch einmal ab oder lade eine neue Sicherung hoch. Bleibt es dabei, lege die Anlagen unter „Anlagen“ selbst an.`;
  if (!run.progress.sevdeskWeb) return "Zuerst den API-Token hinterlegen oder eine Sicherung aus der Web-Oberfläche hochladen.";
  if (run.status !== "fertig") return "Die letzte Übernahme ist nicht fertig geworden. Lade alle Teile der Sicherung noch einmal hoch.";
  return "Der Sicherung fehlt das Anlagenverzeichnis. Kopiere das Skript im Schritt „Sicherung aus der Web-Oberfläche“ neu, sichere noch einmal und lade alle Teile hoch. Fehlt es danach noch, liefert sevDesk es nicht; lege die Anlagen dann unter „Anlagen“ selbst an.";
}

/** Fehler, mit dem sevDesk /Asset beantwortet hat; null, wenn die Sicherung die Anfrage nicht enthält (wiedergabeFetch) */
function refusal(progress: LexofficeImportProgress): string | null {
  const message = progress.failed.find((f) => f.lexofficeId === "asset")?.message;
  return message && !message.includes("Nicht in der Sicherung") ? message : null;
}
