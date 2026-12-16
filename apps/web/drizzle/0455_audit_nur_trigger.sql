-- Audit-Log, Kopf der Kette und Siegel schreiben nur die Trigger: Ihre Funktionen laufen mit den Rechten des
-- Eigentümers, damit die getrennte App-Anmeldung diese Tabellen nur lesen muss (grantApplicationAccess in roles.ts).
-- Sonst hängte eine übernommene App erfundene Einträge als gültige Glieder an die Kette oder trüge ein Siegel vorab
-- ein, an dem die spätere Festschreibung scheitert. SECURITY DEFINER braucht einen festen Suchpfad mit pg_temp am Ende
-- (https://www.postgresql.org/docs/18/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY).
-- haben_audit_chain_head läuft aufgeschoben beim Commit, also nicht mehr innerhalb von haben_audit.
ALTER FUNCTION haben_audit() SECURITY DEFINER SET search_path = public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION haben_seal() SECURITY DEFINER SET search_path = public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION haben_seal_asset() SECURITY DEFINER SET search_path = public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION haben_audit_chain_head() SECURITY DEFINER SET search_path = public, pg_temp;
--> statement-breakpoint
-- Alle übrigen Triggerfunktionen nennen Tabellen ohne Schema. Mit demselben Suchpfad überdeckt keine temporäre Tabelle
-- einer Sitzung sie, auch wenn die App-Anmeldung TEMP doch wieder hat
-- (https://www.postgresql.org/docs/18/runtime-config-client.html#GUC-SEARCH-PATH).
-- Der Suchpfad gilt auch für die Funktionen, die sie aufrufen.
DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prorettype = 'trigger'::regtype
       AND p.proname LIKE 'haben\_%' AND NOT p.prosecdef
     ORDER BY p.proname
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', fn);
  END LOOP;
END;
$$;
