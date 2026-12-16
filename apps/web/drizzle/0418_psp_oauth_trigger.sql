-- OAuth-Anmeldungen sind kurzlebig; das Audit protokolliert ihren Lebenszyklus mit Akteur.
-- haben_audit lässt ciphertext wie bei den übrigen Zugängen aus.
CREATE TRIGGER psp_oauth_audit AFTER INSERT OR UPDATE OR DELETE ON psp_oauth
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER psp_oauth_no_truncate BEFORE TRUNCATE ON psp_oauth
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
