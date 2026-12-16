import { isDeepStrictEqual } from "node:util";
import type postgres from "postgres";

// Die Trigger aus PostgreSQL bilden die unabhängige Gegenprobe für die erzeugte Funktion.
export async function pruefeListe(sql: postgres.Sql, sealedTables: string[]) {
  const versiegelt = new Set(sealedTables.map((t) => t.replace(/^public\./, "")));
  // Sie selbst trägt die Kette (audit_log, audit_chain) bzw. 0311 gleicht sie ab (seals). Formate, Dokumente und Inhalte
  // der Siegel prüft haben_integrity_problems gegen Audit-Log und Hash des Siegels (#2780)
  const ausnahmen = new Set(["audit_log", "audit_chain", "seals", "seal_formats", "seal_documents", "seal_contents"]);
  // Masken für Zeile, INSERT, DELETE und UPDATE in https://github.com/postgres/postgres/blob/REL_19_STABLE/src/include/catalog/pg_trigger.h
  // Auch inaktive Sperren erfassen. Nur O und A feuern im Normalbetrieb (https://www.postgresql.org/docs/19/catalog-pg-trigger.html).
  const sperren = await sql<{ name: string; aktiv: boolean }[]>`select c.relname as name, bool_or(t.tgenabled in ('O', 'A')) as aktiv from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      where not t.tgisinternal and c.relnamespace = 'public'::regnamespace and t.tgfoid = 'public.haben_append_only()'::regprocedure
        and t.tgtype & 25 = 25 group by c.relname`;
  const ohneSiegel = sperren.filter(({ name }) => !versiegelt.has(name) && !ausnahmen.has(name));
  const inaktiv = ohneSiegel.filter((t) => !t.aktiv).map((t) => t.name);
  if (inaktiv.length) throw new Error(`Append-only-Trigger inaktiv für ${inaktiv.join(", ")}`);
  const erwartet = ohneSiegel.map((t) => t.name);
  // Wie im Inventar immer public prüfen, auch bei anderem Suchpfad (https://www.postgresql.org/docs/19/ddl-schemas.html#DDL-SCHEMAS-PATH).
  const [liste] = await sql<{ tabellen: string[] }[]>`select public.haben_audited_append_only_tables() as tabellen`;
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
