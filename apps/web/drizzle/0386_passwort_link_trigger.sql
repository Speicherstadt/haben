-- Link für ein neues Passwort (#2300) wie die Einladung (0149): eingelöst oder zurückgezogen wird er einmal, Inhalt und
-- Frist bleiben, gelöscht wird nichts. Jede Änderung steht mit dem Akteur im Audit-Log.
CREATE FUNCTION haben_check_password_reset_link() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Links für ein neues Passwort werden nicht gelöscht, nur zurückgezogen' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR OLD.redeemed_at IS NOT NULL OR OLD.revoked_at IS NOT NULL
     OR (NEW.redeemed_at IS NOT NULL AND NEW.revoked_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Link % ist schon eingelöst oder zurückgezogen', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER password_reset_links_check BEFORE UPDATE OR DELETE ON password_reset_links
  FOR EACH ROW EXECUTE FUNCTION haben_check_password_reset_link();
--> statement-breakpoint
CREATE TRIGGER password_reset_links_audit AFTER INSERT OR UPDATE ON password_reset_links
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER password_reset_links_no_truncate BEFORE TRUNCATE ON password_reset_links
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
