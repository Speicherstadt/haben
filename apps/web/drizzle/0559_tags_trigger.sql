-- Tags (#2377): Anlegen, Umbenennen, Zuordnen und Entfernen stehen im Änderungsprotokoll. Beide Tabellen liegen außerhalb
-- jedes Siegels; Tags und Zuordnungen dürfen gelöscht werden.
CREATE TRIGGER tags_audit AFTER INSERT OR UPDATE OR DELETE ON tags
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER tags_no_truncate BEFORE TRUNCATE ON tags
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER contact_tags_audit AFTER INSERT OR UPDATE OR DELETE ON contact_tags
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER contact_tags_no_truncate BEFORE TRUNCATE ON contact_tags
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
