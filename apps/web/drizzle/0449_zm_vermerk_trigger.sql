-- Abgabevermerk der Zusammenfassenden Meldung (#2727). Der Vermerk ist wie die Übermittlungen nur anhängbar und steht im
-- Audit-Log; das Protokoll-PDF liegt im Dokumentenspeicher unter seinem SHA-256. Der Trigger prüft ein zweites Mal, was der
-- Server vorher prüft: Vermerkt wird nur ein Quartal, für das Haben noch keine Meldung echt übermittelt hat.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE TRIGGER zm_filings_append_only BEFORE UPDATE OR DELETE ON zm_filings
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER zm_filings_audit AFTER INSERT ON zm_filings
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER zm_filings_no_truncate BEFORE TRUNCATE ON zm_filings
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE FUNCTION haben_check_new_zm_filing() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM zm_submissions s WHERE s.year = NEW.year AND s.month = NEW.month AND s.kind = 'send' AND s.ok) THEN
    RAISE EXCEPTION 'Die Zusammenfassende Meldung ist schon aus Haben übermittelt' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER zm_filings_check BEFORE INSERT ON zm_filings
  FOR EACH ROW EXECUTE FUNCTION haben_check_new_zm_filing();
--> statement-breakpoint
-- Liste wie in 0442, ergänzt um den Abgabevermerk der Zusammenfassenden Meldung.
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
    'vat_extension_submissions', 'vat_items_since', 'vat_return_submissions', 'write_offs', 'year_closings', 'zm_filings', 'zm_submissions']
$$;
