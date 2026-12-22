-- Geldkonto einer Kreditkarte fest nach der ersten Buchung (#2615): Wie beim Bank-Sachkonto und Verrechnungskonto (0423)
-- gilt das auch für den Wechsel auf die Kreditkartenabrechnung (card_clearing_account) und zurück. Die Funktion prüft die
-- neue Spalte mit; der Trigger feuert auch bei ihr.

SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_check_bank_account_ledger() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.ledger_index IS DISTINCT FROM OLD.ledger_index OR NEW.bank_ledger_index IS DISTINCT FROM OLD.bank_ledger_index
    OR NEW.card_clearing_account IS DISTINCT FROM OLD.card_clearing_account THEN
    PERFORM 1 FROM bank_transactions WHERE bank_account_id = NEW.id ORDER BY id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM allocations a JOIN bank_transactions t ON t.id = a.transaction_id WHERE t.bank_account_id = NEW.id) THEN
      RAISE EXCEPTION 'Ein Umsatz des Kontos ist zugeordnet; das Sachkonto ist fest' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM bank_opening_balances WHERE bank_account_id = NEW.id) THEN
      RAISE EXCEPTION 'Das Konto hat einen Anfangsbestand; das Sachkonto ist fest' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER bank_accounts_geldkonto_fest ON bank_accounts;
--> statement-breakpoint
CREATE TRIGGER bank_accounts_geldkonto_fest BEFORE UPDATE OF ledger_index, bank_ledger_index, card_clearing_account ON bank_accounts
  FOR EACH ROW EXECUTE FUNCTION haben_check_bank_account_ledger();
