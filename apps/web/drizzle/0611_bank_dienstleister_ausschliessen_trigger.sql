-- Auch das Konto eines Zahlungsdienstleisters lässt sich ausschließen (#2864), etwa ein versehentlich angelegtes. Es gilt dieselbe
-- Bedingung wie beim Bankkonto: keine wirksame Zuordnung, Verrechnung oder Ausbuchung eines Umsatzes. Sein Verrechnungskonto
-- bleibt vergeben, aufgehobene Buchungen darauf behalten so ihr Konto. Sonst wie in 0587.
CREATE OR REPLACE FUNCTION haben_check_bank_account_exclusion() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.excluded_at IS NOT NULL AND OLD.excluded_at IS NULL THEN
    PERFORM 1 FROM bank_transactions WHERE bank_account_id = NEW.id ORDER BY id FOR UPDATE;
    IF EXISTS (
      SELECT 1 FROM allocations a JOIN bank_transactions t ON t.id = a.transaction_id
       WHERE t.bank_account_id = NEW.id AND a.reverses_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM allocations r WHERE r.reverses_id = a.id)
    ) THEN
      RAISE EXCEPTION 'Ein Umsatz des Kontos ist noch zugeordnet' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM bank_neutralizations n JOIN bank_transactions t ON t.id IN (n.transaction_id, n.counter_transaction_id)
       WHERE t.bank_account_id = NEW.id AND n.reverses_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM bank_neutralizations r WHERE r.reverses_id = n.id)
    ) THEN
      RAISE EXCEPTION 'Ein Umsatz des Kontos ist noch verrechnet' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM write_offs w JOIN bank_transactions t ON t.id = w.transaction_id
       WHERE t.bank_account_id = NEW.id AND w.reverses_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM write_offs r WHERE r.reverses_id = w.id)
    ) THEN
      RAISE EXCEPTION 'Zu einem Umsatz des Kontos gibt es noch eine Ausbuchung' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
