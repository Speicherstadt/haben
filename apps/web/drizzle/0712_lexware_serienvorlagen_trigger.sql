-- Übernahme der Serienvorlagen aus Lexware Office im Audit-Log, wie moco_recurring_templates (0522).
CREATE TRIGGER lexoffice_recurring_templates_audit AFTER INSERT OR UPDATE OR DELETE ON lexoffice_recurring_templates
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
-- TRUNCATE ginge am Audit-Log vorbei (0201)
CREATE TRIGGER lexoffice_recurring_templates_no_truncate BEFORE TRUNCATE ON lexoffice_recurring_templates
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
