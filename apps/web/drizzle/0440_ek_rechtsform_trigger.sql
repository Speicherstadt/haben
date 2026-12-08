-- #677: Eng begrenzter Statuswechsel; alle anderen Rechtsform- und Festschreibungssperren bleiben.
CREATE OR REPLACE FUNCTION haben_check_company_rechtsform() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.rechtsform IS NOT DISTINCT FROM OLD.rechtsform THEN
    RETURN NEW;
  END IF;
  PERFORM haben_lock_audit_chain();
  -- Nur die Registereintragung desselben Einzelunternehmens ändert keine Buchungslogik (§ 19, § 37a HGB).
  IF OLD.rechtsform IN ('einzelunternehmen', 'ek') AND NEW.rechtsform IN ('einzelunternehmen', 'ek') THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM journal_entries) THEN
    RAISE EXCEPTION 'Es gibt schon Buchungen. Die Rechtsform lässt sich nur vor der ersten Buchung festlegen.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM invoices WHERE status = 'final' AND advance_accounting = 'deferred') THEN
    RAISE EXCEPTION 'Es gibt eine festgeschriebene Anzahlungsanforderung. Die Rechtsform ist damit festgelegt.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
