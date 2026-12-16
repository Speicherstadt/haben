-- Die automatische Entscheidung behält die Quellenprüfung aus #865. Von Hand darf nur dieselbe
-- nachgewiesene Originaldatei überstimmt werden, nie ein gemeinsamer Nachweis aus einer Wiederbeobachtung.
-- Beispiel: PayPal-Autorisierung und Express-Zahlung aus derselben Datei, siehe
-- https://github.com/Speicherstadt/haben/issues/2025#issuecomment-7258188505
CREATE FUNCTION haben_bank_duplicate_import_blocked(left_id uuid, right_id uuid, manual boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN manual IS NOT TRUE THEN haben_bank_shared_fetch(left_id, right_id)
    ELSE EXISTS (
      SELECT 1
      FROM (
        SELECT import_id, true AS ursprung FROM bank_transactions WHERE id = left_id
        UNION ALL SELECT bank_import_id, false FROM bank_import_transactions WHERE transaction_id = left_id
      ) links
      JOIN (
        SELECT import_id, true AS ursprung FROM bank_transactions WHERE id = right_id
        UNION ALL SELECT bank_import_id, false FROM bank_import_transactions WHERE transaction_id = right_id
      ) rechts USING (import_id)
      JOIN bank_imports i ON i.id = links.import_id
      WHERE NOT (links.ursprung AND rechts.ursprung AND (
        i.format IN ('dkb-csv', 'dkb-csv-alt', 'n26-csv', 'swan-csv', 'commerzbank-csv', 'bw-bank-csv',
          'ing-csv', 'c24-csv', 'deutsche-bank-group-csv', 'csv-zuordnung', 'camt053', 'accountable-xlsx',
          'paypal-csv', 'stripe-csv', 'shopify-payments-csv', 'ebay-csv', 'etsy-csv')
        OR (i.format = 'amazon-settlement' AND coalesce((
          SELECT bool_and(a.quelle = 'datei') FROM amazon_settlement_reports a WHERE a.bank_import_id = i.id
        ), false))
      ))
    )
  END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_check_new_bank_duplicate_review() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.decision <> 'pending' OR NOT EXISTS (
    SELECT 1 FROM bank_transactions a JOIN bank_transactions b ON b.bank_account_id = a.bank_account_id
    WHERE a.id = NEW.transaction_id AND b.id = NEW.original_transaction_id AND a.id <> b.id
      AND CASE WHEN NEW.manual
        THEN NOT haben_bank_duplicate_import_blocked(a.id, b.id, true)
        ELSE b.import_id <> a.import_id
      END
  ) THEN
    IF NEW.manual THEN
      RAISE EXCEPTION 'Manuelle Dubletten brauchen zwei Umsätze desselben Kontos ohne gesperrte gemeinsame Herkunft' USING ERRCODE = 'check_violation';
    END IF;
    RAISE EXCEPTION 'Ein neuer Dublettenverdacht braucht dasselbe Konto und verschiedene Importe' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Die manuelle Auswahl und ihre Bestätigung prüfen beide Umsätze. Automatische Entscheidungen
-- behalten die bisherige Prüfung des zu markierenden Umsatzes und dieselbe Reihenfolge der Gründe.
CREATE FUNCTION haben_bank_duplicate_offen_block_reason(candidate_id uuid, original_id uuid, manual boolean) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM allocations a WHERE a.transaction_id IN (candidate_id, auch_original) AND a.reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM allocations r WHERE r.reverses_id = a.id)
    ) THEN 'Erst die Zuordnung aufheben'
    WHEN haben_bank_neutralized(candidate_id) OR haben_bank_neutralized(auch_original)
      THEN 'Erst die Verrechnung aufheben'
    WHEN EXISTS (
      SELECT 1 FROM write_offs w WHERE w.transaction_id IN (candidate_id, auch_original) AND w.reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM write_offs r WHERE r.reverses_id = w.id)
    ) THEN 'Erst die Ausbuchung aufheben'
    -- Store-Auszahlungen verknüpfen ihre Erlösanteile über die Referenz statt über eine Zuordnung.
    WHEN EXISTS (
      SELECT 1 FROM bank_transactions t
      JOIN bank_accounts a ON a.id = t.bank_account_id
      JOIN store_payouts p ON p.store = a.provider AND t.bank_reference = ANY(p.covered)
      WHERE t.id IN (candidate_id, auch_original)
    ) THEN 'Der Umsatz gehört zu einer bereits übernommenen Store-Auszahlung'
    WHEN manual AND EXISTS (
      SELECT 1 FROM bank_transactions t
      JOIN bank_accounts a ON a.id = t.bank_account_id
      WHERE t.id IN (candidate_id, auch_original)
        AND (t.amount = 0 OR (a.purpose = 'privat' AND EXISTS (
          SELECT 1 FROM bank_private_marks m WHERE m.transaction_id = t.id
        )))
    ) THEN 'Beide Umsätze müssen offen und ungleich null sein'
  END
  FROM (SELECT CASE WHEN manual THEN original_id END AS auch_original) umfang;
$$;
--> statement-breakpoint
-- § 146 Abs. 4 AO verlangt, dass der ursprüngliche Inhalt feststellbar bleibt.
-- Deshalb schreibt Haben Entscheidung und Rücknahme getrennt zu den erhaltenen Importzeilen.
-- https://www.gesetze-im-internet.de/ao_1977/__146.html
CREATE OR REPLACE FUNCTION haben_check_bank_duplicate_decision() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  d bank_duplicate_reviews%ROWTYPE;
  active_id uuid;
  blocking_reason text;
BEGIN
  SELECT * INTO STRICT d FROM bank_duplicate_reviews WHERE id = NEW.review_id;
  PERFORM 1 FROM bank_transactions WHERE id IN (d.transaction_id, d.original_transaction_id) ORDER BY id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM bank_transactions t JOIN bank_accounts a ON a.id = t.bank_account_id
    WHERE t.id = d.transaction_id AND a.excluded_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Das Konto ist ausgeschlossen' USING ERRCODE = 'check_violation';
  END IF;
  active_id := haben_active_bank_duplicate_decision(d.id);
  IF NEW.reverses_id IS NOT NULL THEN
    IF NEW.reverses_id IS DISTINCT FROM active_id THEN
      RAISE EXCEPTION 'Die Entscheidung ist nicht mehr wirksam' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF active_id IS NOT NULL THEN
    RAISE EXCEPTION 'Der Dublettenverdacht ist bereits entschieden' USING ERRCODE = 'check_violation';
  END IF;
  IF haben_bank_duplicate_import_blocked(d.transaction_id, d.original_transaction_id, d.manual) THEN
    RAISE EXCEPTION 'Beide Umsätze stammen aus einem gemeinsamen Abruf' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.decision = 'duplicate' THEN
    IF haben_bank_duplicate(d.transaction_id) THEN
      RAISE EXCEPTION 'Der Umsatz ist bereits als Dublette bestätigt' USING ERRCODE = 'check_violation';
    END IF;
    -- Die Entscheidungen teilen eine gesperrte Umsatzzeile, auch wenn ihr Verdachtspaar verschieden ist.
    blocking_reason := haben_bank_duplicate_block_reason(d.transaction_id, d.original_transaction_id);
    IF blocking_reason IS NOT NULL THEN
      RAISE EXCEPTION '%', blocking_reason USING ERRCODE = 'check_violation';
    END IF;
    blocking_reason := haben_bank_duplicate_offen_block_reason(d.transaction_id, d.original_transaction_id, d.manual);
    IF blocking_reason IS NOT NULL THEN
      RAISE EXCEPTION '%', blocking_reason USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
