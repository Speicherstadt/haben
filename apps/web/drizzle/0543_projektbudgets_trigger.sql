-- Projekte mit Budget und die Zuordnung der Rechnungen im Audit-Log: Anlegen, Ändern, Archivieren und Löschen eines
-- Projekts und jede Zuordnung, auch die einer festgeschriebenen Rechnung, die sich ändern lässt.
CREATE TRIGGER projects_audit AFTER INSERT OR UPDATE OR DELETE ON projects
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
-- TRUNCATE ginge am Audit-Log vorbei (0201)
CREATE TRIGGER projects_no_truncate BEFORE TRUNCATE ON projects
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER invoice_projects_audit AFTER INSERT OR UPDATE OR DELETE ON invoice_projects
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER invoice_projects_no_truncate BEFORE TRUNCATE ON invoice_projects
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
