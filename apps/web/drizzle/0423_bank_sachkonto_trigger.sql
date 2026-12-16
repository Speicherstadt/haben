-- Geldkonto eines Bankkontos fest nach der ersten Buchung (#1853): Bank-Sachkonto (bank_ledger_index) und Verrechnungskonto
-- eines Zahlungsdienstleisters (ledger_index) lassen sich nur ändern, solange kein Umsatz des Kontos zugeordnet ist und
-- es keinen Anfangsbestand hat. Sonst stünde ein Teil der Buchungen des Kontos auf dem alten, der Rest auf dem neuen
-- Sachkonto (GoBD: keine nachträgliche Umkontierung). Der Server prüft das vorher; der Trigger prüft es ein zweites Mal
-- und sperrt dazu die Umsätze des Kontos wie 0196 beim Ausschließen: Eine gleichzeitige Zuordnung wartet, bis die
-- Änderung feststeht, und liest das Konto danach neu (lockTransaction). Der Schritt steht über den vorhandenen
-- Audit-Trigger von bank_accounts im Änderungsprotokoll.

SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_check_bank_account_ledger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.ledger_index IS DISTINCT FROM OLD.ledger_index OR NEW.bank_ledger_index IS DISTINCT FROM OLD.bank_ledger_index THEN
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
CREATE TRIGGER bank_accounts_geldkonto_fest BEFORE UPDATE OF ledger_index, bank_ledger_index ON bank_accounts
  FOR EACH ROW EXECUTE FUNCTION haben_check_bank_account_ledger();
