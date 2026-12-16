-- Empfangszuordnung ist änderbar, aber jede Auswahl und Trennung bleibt nachvollziehbar.
CREATE TRIGGER ebay_deletion_settings_audit AFTER INSERT OR UPDATE OR DELETE ON ebay_deletion_settings
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER ebay_deletion_settings_no_truncate BEFORE TRUNCATE ON ebay_deletion_settings
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
