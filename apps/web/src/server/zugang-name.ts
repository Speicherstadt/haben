import { type AnyColumn, sql } from "drizzle-orm";
import { schema } from "./db/index.ts";

/**
 * Name des Zugangs zu einer Konto-ID in Listen und Protokollen, in einer Abfrage mit leftJoin auf `user`. Einen entfernten
 * Inhaber (#3937) nennt sonst nur seine ID; sein letzter Name steht im Audit-Log.
 */
export const zugangName = (id: AnyColumn) => sql<string | null>`coalesce(${schema.user.name}, (
  select entfernt.old_value->>'name' from audit_log entfernt
  where entfernt.table_name = 'user' and entfernt.action = 'DELETE' and entfernt.row_id = ${id}
  order by entfernt.seq desc limit 1))`;
