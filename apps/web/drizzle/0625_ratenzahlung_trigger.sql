-- Ratenzahlung (#4065): änderbar und löschbar, Vereinbaren, Fälligstellen und Aufheben stehen im Audit-Log. Kein TRUNCATE,
-- das liefe am Audit-Log vorbei. Die Tabelle liegt außerhalb jedes Siegels.
CREATE TRIGGER installment_plans_audit AFTER INSERT OR UPDATE OR DELETE ON installment_plans
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER installment_plans_no_truncate BEFORE TRUNCATE ON installment_plans
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
