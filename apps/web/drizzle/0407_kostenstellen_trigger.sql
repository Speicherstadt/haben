-- Eigene Kostenstellen (#313). Codes und Dimension bleiben stabil; archivierte Einträge sind weiter lesbar.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE FUNCTION haben_cost_centers_fest() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.code IS DISTINCT FROM OLD.code OR NEW.dimension IS DISTINCT FROM OLD.dimension THEN
    RAISE EXCEPTION 'Kennung und Dimension einer Kostenstelle bleiben fest; Kostenstellen können archiviert werden'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER cost_centers_fest BEFORE UPDATE OR DELETE ON cost_centers
  FOR EACH ROW EXECUTE FUNCTION haben_cost_centers_fest();
--> statement-breakpoint
CREATE TRIGGER cost_centers_no_truncate BEFORE TRUNCATE ON cost_centers
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER cost_centers_audit AFTER INSERT OR UPDATE ON cost_centers
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
-- Neue Anlagen-Siegel enthalten die Kostenstellen. Die Spaltenliste jedes früheren Siegels bleibt unverändert.
CREATE OR REPLACE FUNCTION haben_seal_columns(tbl text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT CASE tbl
    WHEN 'journal_entries' THEN jsonb_build_object(
      'journal_entries', haben_columns('journal_entries'), 'journal_lines', haben_columns('journal_lines'))
    WHEN 'invoices' THEN jsonb_build_object(
      'invoices', haben_columns('invoices'), 'invoice_lines', haben_columns('invoice_lines'),
      'invoice_taxes', haben_columns('invoice_taxes'), 'invoice_attachments', haben_columns('invoice_attachments'))
    WHEN 'documents' THEN jsonb_build_object(
      'documents', haben_columns('documents'), 'document_amounts', haben_columns('document_amounts'),
      'document_splits', haben_columns('document_splits'))
    WHEN 'vat_returns' THEN jsonb_build_object(
      'vat_returns', haben_columns('vat_returns'), 'vat_return_filings', haben_columns('vat_return_filings'))
    WHEN 'cash_entries' THEN jsonb_build_object('cash_entries', haben_columns('cash_entries'))
    WHEN 'allocations' THEN jsonb_build_object('allocations', haben_columns('allocations'))
    WHEN 'pauschalen' THEN jsonb_build_object('pauschalen', haben_columns('pauschalen'))
    -- Dazu die Werte der Anlage, die mit der AfA dieses Jahres fest werden (haben_reject_booked_asset, 0342): errechnet in
    -- haben_seal_digest, keine Spalten einer Kindtabelle
    WHEN 'asset_depreciations' THEN jsonb_build_object('asset_depreciations', haben_columns('asset_depreciations'),
      'assets', jsonb_build_array('special_depreciation', 'disposal_date', 'disposal_withdrawal', 'linear_from_year'))
    WHEN 'document_cancellations' THEN jsonb_build_object('document_cancellations', haben_columns('document_cancellations'))
    WHEN 'payslips' THEN jsonb_build_object('payslips', haben_columns('payslips'))
    WHEN 'payslip_cancellations' THEN jsonb_build_object('payslip_cancellations', haben_columns('payslip_cancellations'))
    -- Ohne die Spalten, die nach dem Festschreiben änderbar bleiben (haben_reject_locked_quote, 0044)
    WHEN 'quotes' THEN jsonb_build_object(
      'quotes', haben_columns('quotes') - ARRAY['decision', 'decided_at', 'invoice_id', 'updated_at'],
      'quote_lines', haben_columns('quote_lines'), 'quote_attachments', haben_columns('quote_attachments'))
    -- Nur die Spalten, die ab der ersten Buchung fest sind (haben_reject_booked_asset, 0342), als feste Liste: Eine spätere
    -- Spalte kommt nicht von selbst dazu, weil Name, Notiz, Abgang und Sonder-AfA späterer Jahre änderbar bleiben. Den
    -- Verweis auf die Eröffnungsbuchung setzt die App vor der ersten AfA; ohne Übernahmewerte bleibt er leer.
    WHEN 'assets' THEN jsonb_build_object('assets', jsonb_build_array('id', 'kind', 'method', 'account', 'acquisition_date', 'cost',
      'useful_life_months', 'document_id', 'opening_date', 'opening_book_value', 'opening_entry_id', 'private_use',
      'degressive_rate', 'memo_value', 'kost1_id', 'kost2_id'))
  END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_reject_booked_asset() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  booked boolean := EXISTS (SELECT 1 FROM asset_depreciations WHERE asset_id = OLD.id) OR OLD.opening_entry_id IS NOT NULL;
  last_booked smallint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF booked OR OLD.document_id IS NOT NULL THEN
      RAISE EXCEPTION 'Anlage % ist gebucht und kann nicht gelöscht werden', OLD.id USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF booked AND (
    NEW.kind IS DISTINCT FROM OLD.kind OR NEW.method IS DISTINCT FROM OLD.method OR NEW.account IS DISTINCT FROM OLD.account
    OR NEW.acquisition_date IS DISTINCT FROM OLD.acquisition_date OR NEW.cost IS DISTINCT FROM OLD.cost
    OR NEW.useful_life_months IS DISTINCT FROM OLD.useful_life_months OR NEW.document_id IS DISTINCT FROM OLD.document_id
    OR NEW.opening_date IS DISTINCT FROM OLD.opening_date OR NEW.opening_book_value IS DISTINCT FROM OLD.opening_book_value
    OR NEW.kost1_id IS DISTINCT FROM OLD.kost1_id OR NEW.kost2_id IS DISTINCT FROM OLD.kost2_id
    OR NEW.private_use IS DISTINCT FROM OLD.private_use
    OR NEW.degressive_rate IS DISTINCT FROM OLD.degressive_rate OR NEW.memo_value IS DISTINCT FROM OLD.memo_value
    -- Den Verweis auf die Eröffnungsbuchung setzt die App vor der ersten AfA; danach ist er fest, auch noch leer (0353)
    OR NEW.opening_entry_id IS DISTINCT FROM OLD.opening_entry_id
  ) THEN
    RAISE EXCEPTION 'Anlage % ist gebucht, die Berechnungsgrundlagen sind unveränderlich', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF booked THEN
    SELECT max(year) INTO last_booked FROM asset_depreciations WHERE asset_id = OLD.id;
  END IF;
  IF booked AND (
    NEW.linear_from_year IS DISTINCT FROM OLD.linear_from_year OR NEW.special_depreciation IS DISTINCT FROM OLD.special_depreciation
  ) THEN
    IF NEW.linear_from_year IS DISTINCT FROM OLD.linear_from_year
      AND (OLD.linear_from_year <= last_booked OR NEW.linear_from_year <= last_booked) THEN
      RAISE EXCEPTION 'Anlage %: Der Wechsel zur linearen AfA geht nur in ein Jahr nach %', OLD.id, last_booked USING ERRCODE = 'check_violation';
    END IF;
    IF (
      SELECT jsonb_agg(entry ORDER BY entry)
      FROM jsonb_array_elements(NEW.special_depreciation) AS entry
      WHERE (entry->>'year')::integer <= last_booked
    ) IS DISTINCT FROM (
      SELECT jsonb_agg(entry ORDER BY entry)
      FROM jsonb_array_elements(OLD.special_depreciation) AS entry
      WHERE (entry->>'year')::integer <= last_booked
    ) THEN
      RAISE EXCEPTION 'Anlage %: Sonder-AfA für bereits gebuchte Jahre ist unveränderlich', OLD.id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF booked AND (
    NEW.disposal_date IS DISTINCT FROM OLD.disposal_date OR NEW.disposal_withdrawal IS DISTINCT FROM OLD.disposal_withdrawal
  ) AND (extract(year FROM OLD.disposal_date) <= last_booked OR extract(year FROM NEW.disposal_date) <= last_booked) THEN
    RAISE EXCEPTION 'Anlage %: Der Abgang geht nur in ein Jahr nach %', OLD.id, last_booked USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
