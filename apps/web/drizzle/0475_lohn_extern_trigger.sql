-- Extern abgerechneter Lohn (#2159): Abrechnungen und ihre Stornos sind nur anhängbar, mit Audit-Log und TRUNCATE-Sperre.
-- Je Mitarbeiter und Monat gibt es entweder eine Abrechnung von Haben oder externe, und laufenden Arbeitslohn extern
-- höchstens einmal. Die App sperrt den Mitarbeiter vorher (FOR UPDATE) und meldet dasselbe verständlich; die Trigger
-- fangen, was an ihr vorbei geschrieben wird.
CREATE FUNCTION haben_check_external_payslip() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM payslips p
     WHERE p.employee_id = NEW.employee_id AND p.year = NEW.year AND p.month = NEW.month
       AND NOT EXISTS (SELECT 1 FROM payslip_cancellations c WHERE c.payslip_id = p.id)
  ) THEN
    RAISE EXCEPTION 'Für Mitarbeiter % gibt es im Monat %/% eine Abrechnung von Haben', NEW.employee_id, NEW.month, NEW.year
      USING ERRCODE = 'unique_violation';
  END IF;
  IF NEW.bezug = 'laufend' AND EXISTS (
    SELECT 1 FROM external_payslips x
     WHERE x.employee_id = NEW.employee_id AND x.year = NEW.year AND x.month = NEW.month AND x.bezug = 'laufend' AND x.id <> NEW.id
       AND NOT EXISTS (SELECT 1 FROM external_payslip_cancellations c WHERE c.external_payslip_id = x.id)
  ) THEN
    RAISE EXCEPTION 'Für Mitarbeiter % ist der laufende Lohn im Monat %/% schon extern gebucht', NEW.employee_id, NEW.month, NEW.year
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER external_payslips_check BEFORE INSERT ON external_payslips
  FOR EACH ROW EXECUTE FUNCTION haben_check_external_payslip();
--> statement-breakpoint
CREATE TRIGGER external_payslips_append_only BEFORE UPDATE OR DELETE ON external_payslips
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER external_payslips_audit AFTER INSERT ON external_payslips
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER external_payslips_no_truncate BEFORE TRUNCATE ON external_payslips
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER external_payslip_cancellations_append_only BEFORE UPDATE OR DELETE ON external_payslip_cancellations
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER external_payslip_cancellations_audit AFTER INSERT ON external_payslip_cancellations
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER external_payslip_cancellations_no_truncate BEFORE TRUNCATE ON external_payslip_cancellations
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
-- Wie in 0127, dazu: keine Abrechnung von Haben in einem Monat mit nicht stornierter externer Abrechnung
CREATE OR REPLACE FUNCTION haben_check_payslip() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM payslips p
     WHERE p.employee_id = NEW.employee_id AND p.year = NEW.year AND p.month = NEW.month AND p.id <> NEW.id
       AND NOT EXISTS (SELECT 1 FROM payslip_cancellations c WHERE c.payslip_id = p.id)
  ) THEN
    RAISE EXCEPTION 'Für Mitarbeiter % gibt es im Monat %/% schon eine Abrechnung', NEW.employee_id, NEW.month, NEW.year
      USING ERRCODE = 'unique_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM external_payslips x
     WHERE x.employee_id = NEW.employee_id AND x.year = NEW.year AND x.month = NEW.month
       AND NOT EXISTS (SELECT 1 FROM external_payslip_cancellations c WHERE c.external_payslip_id = x.id)
  ) THEN
    RAISE EXCEPTION 'Für Mitarbeiter % ist der Monat %/% extern abgerechnet', NEW.employee_id, NEW.month, NEW.year
      USING ERRCODE = 'unique_violation';
  END IF;
  IF NEW.replaces_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM payslips p JOIN payslip_cancellations c ON c.payslip_id = p.id
     WHERE p.id = NEW.replaces_id AND p.employee_id = NEW.employee_id AND p.year = NEW.year AND p.month = NEW.month
  ) THEN
    RAISE EXCEPTION 'Abrechnung % ist keine stornierte Abrechnung desselben Mitarbeiters und Monats', NEW.replaces_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Liste aus 0462, ergänzt um die externen Abrechnungen und ihre Stornos.
CREATE OR REPLACE FUNCTION haben_audited_append_only_tables() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[
    'amazon_settlement_reports', 'annual_submission_figures', 'annual_submissions', 'app_versions', 'archive_files', 'audit_hash_since',
    'bank_duplicate_check', 'bank_duplicate_decisions', 'bank_duplicate_reviews', 'bank_import_transactions', 'bank_imports', 'bank_manual_entries',
    'bank_manual_entry_references', 'bank_neutralizations', 'bank_opening_balances', 'bank_transactions', 'contact_versions',
    'datev_bookings', 'datev_personenkonten', 'delivery_note_cancellations', 'delivery_notes', 'dividends', 'document_iban_decisions',
    'document_settlements', 'dunnings', 'ebay_deletion_notifications', 'elster_messages', 'external_import_settlements', 'external_imports',
    'external_payslip_cancellations', 'external_payslips',
    'gbr_assignments', 'import_batches', 'import_conflicts', 'import_movements', 'import_resolutions', 'import_sources', 'inbox_messages',
    'invoice_settlements', 'journal_umstellung', 'kapest_submissions', 'legacy_bank_transactions', 'legacy_dunning_files', 'legacy_dunnings',
    'legacy_feed_entries', 'legacy_file_states', 'legacy_order_documents', 'legacy_order_files', 'legacy_order_pdf_attempts',
    'legacy_vat_report_files', 'legacy_vat_reports', 'legacy_voucher_payments', 'lexoffice_voucher_files', 'lexoffice_vouchers',
    'local_owner_recoveries', 'lsta_submissions', 'lstb_submissions', 'mail_log', 'order_confirmations', 'password_changes',
    'postfach_documents', 'postfach_erledigt', 'postfach_requests', 'reserved_ledger_accounts', 'sepa_direct_debit_items', 'sepa_direct_debits',
    'sepa_mandate_files', 'sepa_mandate_revocations', 'sepa_mandates', 'sepa_transfer_items', 'sepa_transfers',
    'sevdesk_accounting_type_decisions', 'sevdesk_accounting_types', 'sevdesk_check_account_balances', 'sevdesk_list_snapshots',
    'sevdesk_tax_sets', 'shareholder_resolution_files', 'shareholder_resolutions', 'sso_issuers', 'sso_takeovers', 'store_payouts',
    'store_reports', 'sv_portal_filings', 'token_events', 'user_logins', 'ustid_bestaetigungen', 'vat_extension_submissions',
    'vat_items_since', 'vat_return_submissions', 'write_offs', 'year_closings', 'zm_filings', 'zm_submissions']
$$;
