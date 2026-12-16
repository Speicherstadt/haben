-- Anthropic-Schlüssel der KI-Auslesung: Eintragen, Ersetzen und Entfernen im Protokoll, der Schlüssel selbst nicht
-- (haben_audit lässt ciphertext weg).
CREATE TRIGGER extraction_key_audit AFTER INSERT OR UPDATE OR DELETE ON extraction_key
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER extraction_key_no_truncate BEFORE TRUNCATE ON extraction_key
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
