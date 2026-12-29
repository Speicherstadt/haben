-- Der Zufallswert geht mit der Zeile ins Audit-Log und damit in den Hash des Eintrags ein, fehlt aber im Jahresarchiv wie der
-- Inhalt. Neu bei jeder Änderung: Sonst wäre er nach dem ersten Bekanntwerden für jeden späteren Stand bekannt.
CREATE FUNCTION haben_audit_zufall() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.audit_zufall := gen_random_uuid();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER contact_notes_audit_zufall BEFORE INSERT OR UPDATE ON contact_notes
  FOR EACH ROW EXECUTE FUNCTION haben_audit_zufall();
--> statement-breakpoint
CREATE TRIGGER contact_files_audit_zufall BEFORE INSERT OR UPDATE ON contact_files
  FOR EACH ROW EXECUTE FUNCTION haben_audit_zufall();
--> statement-breakpoint
CREATE TRIGGER loan_files_audit_zufall BEFORE INSERT OR UPDATE ON loan_files
  FOR EACH ROW EXECUTE FUNCTION haben_audit_zufall();
