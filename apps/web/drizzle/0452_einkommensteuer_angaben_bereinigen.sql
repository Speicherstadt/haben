-- Einkommensteuer ausgebaut (#2739), zweiter Teil nach 0451, die die Tabellen der ESt-Angaben, der Belege von ELSTER
-- (VaSt) und der Berechtigungen gelöscht hat. Ihre Zeilen im Audit-Log bleiben, die Hash-Kette bleibt heil; nur die
-- Prüfung der anhängbaren Tabellen kennt sie nicht mehr. Aus den persönlichen Angaben fällt, was nur die
-- Einkommensteuererklärung brauchte: Religion und Beruf der Person, Ehegatte, Veranlagung und Heiratsdatum.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
-- Liste wie in 0449, ohne brm_requests, vast_belege und vast_requests.
CREATE OR REPLACE FUNCTION haben_audited_append_only_tables() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[
    'amazon_settlement_reports', 'annual_submission_figures', 'annual_submissions', 'app_versions', 'archive_files', 'audit_hash_since',
    'bank_duplicate_check', 'bank_duplicate_decisions', 'bank_duplicate_reviews', 'bank_import_transactions', 'bank_imports', 'bank_manual_entries',
    'bank_manual_entry_references', 'bank_neutralizations', 'bank_opening_balances', 'bank_transactions', 'contact_versions',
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
    'store_payouts', 'store_reports', 'sv_portal_filings', 'token_events', 'user_logins', 'ustid_bestaetigungen', 'vat_extension_submissions', 'vat_items_since', 'vat_return_submissions', 'write_offs', 'year_closings', 'zm_filings', 'zm_submissions']
$$;
--> statement-breakpoint
UPDATE company
SET taxpayer = (taxpayer - 'b' - 'veranlagung' - 'verheiratetSeit')
  || CASE WHEN jsonb_typeof(taxpayer -> 'a') = 'object' THEN jsonb_build_object('a', (taxpayer -> 'a') - 'religion' - 'beruf') ELSE '{}'::jsonb END
WHERE taxpayer ?| ARRAY['b', 'veranlagung', 'verheiratetSeit']
  OR (taxpayer -> 'a') ?| ARRAY['religion', 'beruf'];
