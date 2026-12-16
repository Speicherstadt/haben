-- „Nur mit Passkey anmelden“ (#2280): Solange der Schalter an ist, bleiben dem Zugang mindestens zwei Passkeys, auch an
-- der Oberfläche vorbei. Beim Entfernen des ganzen Zugangs (Kaskade) ist die Zeile in "user" schon weg und nichts sperrt.
CREATE FUNCTION haben_passkey_minimum() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  disabled timestamptz;
BEGIN
  -- Zeile des Zugangs sperren: Zwei gleichzeitige Löschungen und das Einschalten zählen so nacheinander
  SELECT password_login_disabled_at INTO disabled FROM "user" WHERE id = OLD.user_id FOR UPDATE;
  IF disabled IS NOT NULL AND (SELECT count(*) FROM passkey WHERE user_id = OLD.user_id AND id <> OLD.id) < 2 THEN
    RAISE EXCEPTION 'Solange die Anmeldung nur mit Passkey geht, bleiben mindestens zwei Passkeys' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER passkey_minimum BEFORE DELETE ON passkey
  FOR EACH ROW EXECUTE FUNCTION haben_passkey_minimum();
--> statement-breakpoint
-- Ohne Sperre umginge TRUNCATE den Trigger oben
CREATE TRIGGER passkey_no_truncate BEFORE TRUNCATE ON passkey
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
