-- Erklärte Befunde der Kettenprüfung (#2267): nur anhängen, jeder Vermerk steht im Audit-Log.
CREATE TRIGGER integrity_explanations_append_only BEFORE UPDATE OR DELETE ON integrity_explanations
  FOR EACH ROW EXECUTE FUNCTION haben_append_only();
--> statement-breakpoint
CREATE TRIGGER integrity_explanations_audit AFTER INSERT ON integrity_explanations
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER integrity_explanations_no_truncate BEFORE TRUNCATE ON integrity_explanations
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
-- Hash über den Stand hinter einem Befund von haben_integrity_problems. Der Text eines Befunds bleibt gleich, wenn jemand
-- denselben Datensatz noch einmal ändert; am Hash fällt es auf, und ein Vermerk gilt dann nicht mehr. Er umfasst alles,
-- was die Prüfung bei diesem Befund vergleicht oder seinetwegen auslässt:
--  * kette: der Eintrag im Audit-Log und der Hash seines Vorgängers
--  * versiegelte Datensätze: Siegel, sein Dokument, fehlende Inhalte und die Daten von heute, gelesen mit der
--    Dokumentfunktion seines Formats; die ändert kein Update. Gibt es kein Siegel oder geht es um eine Spalte, die es nicht
--    abdeckt, dazu die Daten im neuesten Format.
--  * nur anhängbare Tabellen: die Zeile und ihr Eintrag im Audit-Log
-- NULL heißt: nicht erklärbar. Das sind Sperren, der Kopf der Kette, Befunde ohne Datensatz, die Vermerke selbst und
-- alles, was sich nicht lesen lässt.
CREATE FUNCTION haben_befund_stand(art text, tabelle text, zeile text, eintrag bigint, befund text) RETURNS text
LANGUAGE plpgsql STABLE
SET TimeZone = 'UTC' SET DateStyle = 'ISO, MDY' SET bytea_output = 'hex' SET IntervalStyle = 'postgres' SET extra_float_digits = 1
SET lc_monetary = 'C' SET search_path = public, pg_temp
AS $$
DECLARE
  protokoll jsonb;
  daten jsonb;
  neuestes jsonb;
  schluessel text;
BEGIN
  IF zeile IS NULL OR art IS NULL OR art NOT IN ('kette', 'siegel', 'abgleich') OR tabelle = 'integrity_explanations' THEN
    RETURN NULL;
  END IF;
  SELECT to_jsonb(a) INTO protokoll FROM audit_log a WHERE a.seq = eintrag;

  IF art = 'kette' THEN
    IF protokoll IS NULL THEN
      RETURN NULL;
    END IF;
    SELECT to_jsonb(a.row_hash) INTO daten FROM audit_log a WHERE a.seq < eintrag ORDER BY a.seq DESC LIMIT 1;
  ELSIF tabelle = ANY (haben_audited_append_only_tables()) THEN
    -- Schlüssel wie in haben_append_only_problems
    SELECT format('concat_ws(%L, %s)', ':', string_agg(format('t.%I', a.attname), ', ' ORDER BY k.nr))
      INTO schluessel
      FROM pg_index i
     CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, nr)
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
     WHERE i.indrelid = to_regclass(tabelle) AND i.indisprimary;
    EXECUTE format('SELECT jsonb_strip_nulls(to_jsonb(t)) FROM %I t WHERE %s = $1', tabelle, schluessel) INTO daten USING zeile;
  ELSIF EXISTS (SELECT 1 FROM seal_formats f WHERE f.table_name = tabelle) THEN
    SELECT jsonb_agg(jsonb_build_object(
             'siegel', to_jsonb(s),
             'dokument', encode(sha256(convert_to(d.body, 'UTF8')), 'hex'),
             'fehlt', (SELECT jsonb_agg(q ORDER BY q) FROM haben_seal_refs(d.body, f.content_paths) q
                        WHERE NOT EXISTS (SELECT 1 FROM seal_contents c WHERE c.sha256 = q)),
             'daten', haben_seal_build(f.builder, s.row_id)) ORDER BY s.id)
      INTO daten
      FROM seals s
      LEFT JOIN seal_documents d ON d.seal_id = s.id
      LEFT JOIN seal_formats f ON f.table_name = s.table_name AND f.format = s.format
     WHERE s.table_name = tabelle AND s.row_id = zeile::uuid;
    IF daten IS NULL OR befund LIKE '%das Siegel nicht abdeckt' THEN
      SELECT haben_seal_build(f.builder, zeile::uuid) INTO neuestes
        FROM seal_formats f WHERE f.table_name = tabelle ORDER BY f.format DESC LIMIT 1;
    END IF;
  ELSE
    RETURN NULL;
  END IF;

  RETURN encode(sha256(convert_to(jsonb_build_array(protokoll, daten, neuestes)::text, 'UTF8')), 'hex');
EXCEPTION WHEN OTHERS THEN
  -- Ein Datensatz, der sich nicht lesen lässt, darf die übrige Prüfung nicht abbrechen; sein Befund bleibt neu.
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- Liste aus 0606 mit den erklärten Befunden.
CREATE OR REPLACE FUNCTION haben_audited_append_only_tables() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['abruf_laeufe',
    'accounting_transitions',
    'allocation_files',
    'allocation_notes',
    'amazon_settlement_reports',
    'annual_submission_figures',
    'annual_submissions',
    'app_versions',
    'archive_files',
    'audit_hash_since',
    'bank_duplicate_check',
    'bank_duplicate_decisions',
    'bank_duplicate_reviews',
    'bank_import_transactions',
    'bank_imports',
    'bank_manual_entries',
    'bank_manual_entry_references',
    'bank_neutralizations',
    'bank_opening_balances',
    'bank_transactions',
    'cash_entry_files',
    'contact_versions',
    'datev_bookings',
    'datev_personenkonten',
    'delivery_note_cancellations',
    'delivery_notes',
    'dividends',
    'document_iban_decisions',
    'document_settlements',
    'dunnings',
    'ebay_deletion_notifications',
    'elster_messages',
    'external_import_settlements',
    'external_imports',
    'gbr_assignments',
    'import_batches',
    'import_conflicts',
    'import_movements',
    'import_resolutions',
    'import_sources',
    'inbox_messages',
    'integrity_explanations',
    'invoice_post_attachments',
    'invoice_settlements',
    'journal_umstellung',
    'kapest_submissions',
    'kleinunternehmer_changes',
    'legacy_bank_transactions',
    'legacy_dunning_files',
    'legacy_dunnings',
    'legacy_feed_entries',
    'legacy_file_states',
    'legacy_order_documents',
    'legacy_order_files',
    'legacy_order_pdf_attempts',
    'legacy_payment_states',
    'legacy_quote_decisions',
    'legacy_vat_report_files',
    'legacy_vat_reports',
    'legacy_voucher_payments',
    'lexoffice_voucher_files',
    'lexoffice_vouchers',
    'local_owner_recoveries',
    'lsta_submissions',
    'lstb_submissions',
    'mail_log',
    'order_confirmations',
    'password_changes',
    'postfach_documents',
    'postfach_erledigt',
    'postfach_requests',
    'reserved_ledger_accounts',
    'sepa_direct_debit_items',
    'sepa_direct_debits',
    'sepa_mandate_files',
    'sepa_mandate_revocations',
    'sepa_mandates',
    'sepa_transfer_items',
    'sepa_transfers',
    'sevdesk_accounting_type_decisions',
    'sevdesk_accounting_types',
    'sevdesk_check_account_balances',
    'sevdesk_list_snapshots',
    'sevdesk_tax_sets',
    'shareholder_resolution_files',
    'shareholder_resolutions',
    'sso_issuers',
    'sso_takeovers',
    'store_payouts',
    'store_reports',
    'sv_portal_filings',
    'token_events',
    'user_logins',
    'ustid_bestaetigungen',
    'vat_extension_submissions',
    'vat_items_since',
    'vat_return_submissions',
    'write_offs',
    'year_closings',
    'zm_filings',
    'zm_submissions']
$$;
