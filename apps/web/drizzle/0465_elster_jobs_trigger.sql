-- Übermittlungen an ELSTER im Hintergrund (#1300): Anlegen und Abschließen eines Auftrags stehen mit Akteur im Audit-Log.
-- TRUNCATE gesperrt wie bei jeder Tabelle, deren Löschen das Audit-Log aufzeichnet.
CREATE TRIGGER elster_jobs_audit AFTER INSERT OR UPDATE OR DELETE ON elster_jobs
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER elster_jobs_no_truncate BEFORE TRUNCATE ON elster_jobs
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
