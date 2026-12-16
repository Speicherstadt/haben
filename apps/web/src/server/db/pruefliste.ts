import { isDeepStrictEqual } from "node:util";
import type postgres from "postgres";

// Die Trigger aus PostgreSQL bilden die unabhängige Gegenprobe für die erzeugte Funktion.
export async function pruefeListe(sql: postgres.Sql, sealedTables: string[]) {
  const versiegelt = new Set(sealedTables.map((t) => t.replace(/^public\./, "")));
  // Sie selbst trägt die Kette (audit_log, audit_chain) bzw. 0311 gleicht sie ab (seals). Formate, Dokumente und Inhalte
  // der Siegel prüft haben_integrity_problems gegen Audit-Log und Hash des Siegels (#2780)
  const ausnahmen = new Set(["audit_log", "audit_chain", "seals", "seal_formats", "seal_documents", "seal_contents"]);
  // tgtype: 1 = je Zeile, 8 = DELETE, 16 = UPDATE
  const nurAnhaengbar = await sql<{ name: string }[]>`select distinct c.relname as name from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      where not t.tgisinternal and t.tgenabled in ('O', 'A') and c.relnamespace = 'public'::regnamespace and t.tgfoid = 'public.haben_append_only()'::regprocedure
        and t.tgtype & 25 = 25 order by 1`;
  const erwartet = nurAnhaengbar.map((r) => r.name).filter((t) => !versiegelt.has(t) && !ausnahmen.has(t));
  const [liste] = await sql<{ tabellen: string[] }[]>`select haben_audited_append_only_tables() as tabellen`;
  if (!liste || !isDeepStrictEqual([...liste.tabellen].sort(), erwartet.sort())) throw new Error("Prüfliste weicht von den Append-only-Triggern ab.");

  // Ohne Audit-Trigger beim Einfügen meldete der Abgleich jede Zeile
  const mitAudit = await sql<{ name: string }[]>`select distinct c.relname as name from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      where not t.tgisinternal and t.tgenabled in ('O', 'A') and c.relnamespace = 'public'::regnamespace and t.tgfoid = 'public.haben_audit()'::regprocedure and t.tgtype & 5 = 5`;
  const auditiert = new Set(mitAudit.map((r) => r.name));
  const fehlen = erwartet.filter((t) => !auditiert.has(t));
  if (fehlen.length) throw new Error(`Audit-Trigger beim Einfügen fehlt für ${fehlen.join(", ")}`);
  return erwartet;
}
