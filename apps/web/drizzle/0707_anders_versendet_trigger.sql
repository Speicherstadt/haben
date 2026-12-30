-- Von Hand als versendet markiert (#4488): änderbar und löschbar, Setzen und Aufheben stehen im Audit-Log. Kein TRUNCATE, das
-- liefe am Audit-Log vorbei. Die Tabelle liegt außerhalb jedes Siegels.
CREATE TRIGGER manual_dispatches_audit AFTER INSERT OR UPDATE OR DELETE ON manual_dispatches
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER manual_dispatches_no_truncate BEFORE TRUNCATE ON manual_dispatches
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
