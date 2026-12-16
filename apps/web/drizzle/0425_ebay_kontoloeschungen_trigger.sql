-- Dokumentierte Verarbeitungsergebnisse sind unveränderlich; keine Käuferkennungen werden gespeichert.
CREATE TRIGGER ebay_deletion_notifications_append_only BEFORE UPDATE OR DELETE ON ebay_deletion_notifications
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER ebay_deletion_notifications_audit AFTER INSERT OR UPDATE OR DELETE ON ebay_deletion_notifications
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER ebay_deletion_notifications_no_truncate BEFORE TRUNCATE ON ebay_deletion_notifications
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
