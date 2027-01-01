-- Zurückgenommene Übernahme aus einem Fremdsystem (#3969): nur anhängbar und versiegelt. Die Rechnung selbst bleibt gesperrt
-- (invoices_locked) und versiegelt.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE FUNCTION haben_check_invoice_withdrawal() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM invoices i
                  WHERE i.id = NEW.invoice_id AND i.locked_at IS NOT NULL AND i.kind = 'rechnung' AND i.external_source = 'fremdsystem') THEN
    RAISE EXCEPTION 'Rechnung % ist keine übernommene Rechnung aus einem Fremdsystem', NEW.invoice_id USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM invoices k WHERE k.corrects_id = NEW.invoice_id) THEN
    RAISE EXCEPTION 'Zu Rechnung % gibt es ein Storno oder eine Korrektur', NEW.invoice_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_withdrawals_check BEFORE INSERT ON invoice_withdrawals
  FOR EACH ROW EXECUTE FUNCTION haben_check_invoice_withdrawal();
--> statement-breakpoint
CREATE TRIGGER invoice_withdrawals_append_only BEFORE UPDATE OR DELETE ON invoice_withdrawals
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER invoice_withdrawals_audit AFTER INSERT ON invoice_withdrawals
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER invoice_withdrawals_no_truncate BEFORE TRUNCATE ON invoice_withdrawals
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
-- Der Index invoices_number_unique lässt eine Nummer ein zweites Mal nur mit dem nächsten Zähler zu. Den gibt es hier allein
-- nach einer Rücknahme; nach einem Storno bleibt die Nummer vergeben.
CREATE FUNCTION haben_check_reused_invoice_number() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM invoices i JOIN invoice_withdrawals w ON w.invoice_id = i.id
                  WHERE i.external_source = 'fremdsystem' AND i.number = NEW.number AND i.external_sequence = NEW.external_sequence - 1) THEN
    RAISE EXCEPTION 'Rechnungsnummer % ist vergeben', NEW.number USING ERRCODE = 'unique_violation', CONSTRAINT = 'invoices_number_unique';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoices_reused_number BEFORE UPDATE OF number, external_source, external_sequence ON invoices
  FOR EACH ROW WHEN (NEW.external_source = 'fremdsystem' AND NEW.external_sequence > 0 AND NEW.number IS NOT NULL AND OLD.locked_at IS NULL)
  EXECUTE FUNCTION haben_check_reused_invoice_number();
--> statement-breakpoint
CREATE TRIGGER invoices_reused_number_insert BEFORE INSERT ON invoices
  FOR EACH ROW WHEN (NEW.external_source = 'fremdsystem' AND NEW.external_sequence > 0 AND NEW.number IS NOT NULL)
  EXECUTE FUNCTION haben_check_reused_invoice_number();
--> statement-breakpoint
-- Neue Art im Siegel (docs/entwicklung-migrationen.md, „Versiegelte Tabellen ändern“)
SELECT haben_migration_begin();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_seal_rows(kind text) RETURNS TABLE (id uuid, fest boolean)
LANGUAGE sql STABLE
BEGIN ATOMIC
  SELECT t.id, t.locked_at IS NOT NULL FROM journal_entries t WHERE $1 = 'journal_entries'
  UNION ALL SELECT t.id, t.locked_at IS NOT NULL FROM invoices t WHERE $1 = 'invoices'
  UNION ALL SELECT t.id, t.locked_at IS NOT NULL FROM documents t WHERE $1 = 'documents'
  UNION ALL SELECT t.id, t.locked_at IS NOT NULL FROM vat_returns t WHERE $1 = 'vat_returns'
  UNION ALL SELECT t.id, true FROM cash_entries t WHERE $1 = 'cash_entries'
  UNION ALL SELECT t.id, true FROM allocations t WHERE $1 = 'allocations'
  UNION ALL SELECT t.id, true FROM pauschalen t WHERE $1 = 'pauschalen'
  UNION ALL SELECT t.id, true FROM asset_depreciations t WHERE $1 = 'asset_depreciations'
  UNION ALL SELECT t.id, true FROM document_cancellations t WHERE $1 = 'document_cancellations'
  UNION ALL SELECT t.id, t.locked_at IS NOT NULL FROM payslips t WHERE $1 = 'payslips'
  UNION ALL SELECT t.id, true FROM payslip_cancellations t WHERE $1 = 'payslip_cancellations'
  UNION ALL SELECT t.id, t.locked_at IS NOT NULL FROM quotes t WHERE $1 = 'quotes'
  UNION ALL SELECT t.id, EXISTS (SELECT 1 FROM asset_depreciations d WHERE d.asset_id = t.id) OR t.opening_entry_id IS NOT NULL
              FROM assets t WHERE $1 = 'assets'
  UNION ALL SELECT t.id, true FROM leased_vehicle_years t WHERE $1 = 'leased_vehicle_years'
  UNION ALL SELECT t.id, t.locked_at IS NOT NULL FROM bank_statements t WHERE $1 = 'bank_statements'
  UNION ALL SELECT t.id, true FROM bank_statement_cancellations t WHERE $1 = 'bank_statement_cancellations'
  UNION ALL SELECT t.id, true FROM trips t WHERE $1 = 'trips'
  UNION ALL SELECT t.id, true FROM trip_log_postings t WHERE $1 = 'trip_log_postings'
  UNION ALL SELECT t.id, true FROM invoice_withdrawals t WHERE $1 = 'invoice_withdrawals';
END;
--> statement-breakpoint
CREATE TRIGGER invoice_withdrawals_seal AFTER INSERT ON invoice_withdrawals
  FOR EACH ROW EXECUTE FUNCTION haben_seal('invoice_withdrawals');
--> statement-breakpoint
DO $$
DECLARE
  ruecknahmen jsonb := jsonb_build_object('art', 'invoice_withdrawals', 'tabelle', 'invoice_withdrawals');
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_invoice_withdrawals_1', ruecknahmen);
  PERFORM haben_seal_format('invoice_withdrawals', 'haben_doc_invoice_withdrawals_1', haben_seal_paths('invoice_withdrawals', ruecknahmen));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);