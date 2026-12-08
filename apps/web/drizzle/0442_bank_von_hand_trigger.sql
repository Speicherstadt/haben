-- Umsätze von Hand (#1867). Ein Eintrag und jede Fundstelle werden nur angehängt (GoBD, BMF-Schreiben vom 28.11.2019, Rz. 108);
-- eine neue Fundstelle ist eine neue Zeile, es gilt die letzte. Der Trigger prüft ein zweites Mal, was der Server vorher
-- prüft: Der Umsatz kommt aus einem Import „hand“ auf einem Bankkonto, eine Gegenzeile hebt genau ihren Eintrag auf.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_append_only BEFORE UPDATE OR DELETE ON bank_manual_entries
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_audit AFTER INSERT ON bank_manual_entries
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_no_truncate BEFORE TRUNCATE ON bank_manual_entries
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER bank_manual_entry_references_append_only BEFORE UPDATE OR DELETE ON bank_manual_entry_references
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER bank_manual_entry_references_audit AFTER INSERT ON bank_manual_entry_references
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER bank_manual_entry_references_no_truncate BEFORE TRUNCATE ON bank_manual_entry_references
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE FUNCTION haben_check_new_bank_manual_entry() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  neu bank_transactions%ROWTYPE;
  alt bank_transactions%ROWTYPE;
  original bank_manual_entries%ROWTYPE;
BEGIN
  SELECT t.* INTO neu FROM bank_transactions t
    JOIN bank_imports i ON i.id = t.import_id
    JOIN bank_accounts a ON a.id = t.bank_account_id
   WHERE t.id = NEW.transaction_id AND i.format = 'hand' AND a.purpose <> 'zahlungsdienstleister';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ein Umsatz von Hand braucht einen Import „hand“ auf einem Bankkonto' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.reverses_id IS NOT NULL THEN
    SELECT * INTO original FROM bank_manual_entries WHERE id = NEW.reverses_id;
    SELECT * INTO alt FROM bank_transactions WHERE id = original.transaction_id;
    IF original.reverses_id IS NOT NULL OR alt.bank_account_id <> neu.bank_account_id OR alt.amount + neu.amount <> 0
       OR alt.booking_date <> neu.booking_date OR alt.currency <> neu.currency THEN
      RAISE EXCEPTION 'Die Gegenzeile eines Stornos hebt genau einen eingetragenen Umsatz am selben Tag auf' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_check BEFORE INSERT ON bank_manual_entries
  FOR EACH ROW EXECUTE FUNCTION haben_check_new_bank_manual_entry();
--> statement-breakpoint
-- Die Verrechnung eines Stornos mit seinem Original bleibt: Aufgehoben wären beide Umsätze wieder offen, der Fehler wieder da.
CREATE FUNCTION haben_check_bank_storno_neutralization() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reverses_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM bank_manual_entries g JOIN bank_manual_entries o ON o.id = g.reverses_id
     WHERE (g.transaction_id, o.transaction_id) IN ((NEW.transaction_id, NEW.counter_transaction_id), (NEW.counter_transaction_id, NEW.transaction_id))
  ) THEN
    RAISE EXCEPTION 'Ein Storno lässt sich nicht aufheben; trag den Umsatz neu ein' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_neutralizations_storno BEFORE INSERT ON bank_neutralizations
  FOR EACH ROW EXECUTE FUNCTION haben_check_bank_storno_neutralization();
--> statement-breakpoint
-- Liste wie in 0438, ergänzt um die Umsätze von Hand und ihre Fundstellen.
CREATE OR REPLACE FUNCTION haben_audited_append_only_tables() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[
    'amazon_settlement_reports', 'annual_submission_figures', 'annual_submissions', 'app_versions', 'archive_files', 'audit_hash_since',
    'bank_duplicate_check', 'bank_duplicate_decisions', 'bank_duplicate_reviews', 'bank_import_transactions', 'bank_imports', 'bank_manual_entries',
    'bank_manual_entry_references', 'bank_neutralizations', 'bank_opening_balances', 'bank_transactions', 'brm_requests', 'contact_versions',
    'datev_bookings', 'datev_personenkonten', 'delivery_notes', 'dividends', 'document_iban_decisions', 'document_settlements', 'dunnings',
    'ebay_deletion_notifications', 'elster_messages', 'external_import_settlements', 'external_imports', 'gbr_assignments', 'import_batches',
    'import_conflicts', 'import_movements', 'import_resolutions', 'import_sources', 'inbox_messages', 'invoice_settlements', 'journal_umstellung',
    'kapest_submissions', 'legacy_bank_transactions', 'legacy_dunning_files', 'legacy_dunnings', 'legacy_feed_entries', 'legacy_file_states',
    'legacy_order_documents', 'legacy_order_files', 'legacy_order_pdf_attempts', 'legacy_vat_report_files', 'legacy_vat_reports',
    'legacy_voucher_payments', 'lexoffice_voucher_files', 'lexoffice_vouchers', 'local_owner_recoveries', 'lsta_submissions', 'lstb_submissions',
    'mail_log', 'order_confirmations', 'password_changes', 'postfach_documents', 'postfach_erledigt', 'postfach_requests',
    'reserved_ledger_accounts', 'sepa_direct_debit_items', 'sepa_direct_debits', 'sepa_mandate_files', 'sepa_mandate_revocations', 'sepa_mandates',
    'sepa_transfer_items', 'sepa_transfers', 'sevdesk_accounting_type_decisions', 'sevdesk_accounting_types', 'sevdesk_check_account_balances',
    'sevdesk_list_snapshots', 'sevdesk_tax_sets', 'shareholder_resolution_files', 'shareholder_resolutions', 'sso_issuers', 'sso_takeovers',
    'store_payouts', 'store_reports', 'sv_portal_filings', 'token_events', 'user_logins', 'ustid_bestaetigungen', 'vast_belege', 'vast_requests',
    'vat_extension_submissions', 'vat_items_since', 'vat_return_submissions', 'write_offs', 'year_closings', 'zm_submissions']
$$;
