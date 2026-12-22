-- Regelbesteuerung ab ohne früheren Kleinunternehmer (#3540, § 19 Abs. 1 Satz 2 und Abs. 3 UStG): Ab dem Tag ändert sich
-- nichts und nichts sperrt. Davor sperrt nur, was als Kleinunternehmer anders aussähe. Mit früherem Kleinunternehmer bleibt
-- alles wie in 0499 und 0506.
-- Ob eine Buchungszeile als Kleinunternehmer anders aussähe: Steuerschlüssel außer „keineVSt“ (Steuer ohne Abzug sieht gleich
-- aus), Umsatz- oder Vorsteuerkonto (dieselben Bereiche wie istDatevSteuerkonto in @haben/core) oder Erlöskonto (Klasse 8 im
-- SKR03, 4 im SKR04, dort auch die Verkäufe mit Buchverlust in Klasse 6). Ein Test vergleicht die Konten mit dem Kern.
CREATE FUNCTION haben_buchungszeile_steuerlich(kontenrahmen kontenrahmen, account text, tax_code text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(tax_code <> 'keineVSt', false) OR CASE WHEN account ~ '^[0-9]{4}$' THEN
    account::int <@ CASE kontenrahmen
      WHEN 'SKR03' THEN '{[1528,1529],[1548,1548],[1556,1579],[1584,1588],[1725,1725],[1728,1728],[1760,1788],[1794,1794],[1798,1798],[8000,8999]}'::int4multirange
      WHEN 'SKR04' THEN '{[1376,1377],[1396,1419],[1431,1434],[1436,1436],[3798,3798],[3800,3839],[3851,3851],[3865,3865],[4000,4999],[6884,6885],[6888,6889]}'::int4multirange
    END
  ELSE false END
$$;
--> statement-breakpoint
-- Aus 0506, mit dem Schalter für die Zeit, die zum Kleinunternehmer wird. Ohne ihn wie bisher.
DROP FUNCTION haben_regelbesteuerung_festgehalten(date, date);
--> statement-breakpoint
CREATE FUNCTION haben_regelbesteuerung_festgehalten(von date, bis date, nur_steuerlich boolean DEFAULT false)
RETURNS TABLE (datum date, art text)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH rechnungen AS (
    SELECT id, kind, corrects_id, net, tax, gross,
           least(issue_date, coalesce(service_from, service_date, issue_date)) AS anfang,
           greatest(issue_date, coalesce(service_to, service_date, issue_date)) AS ende
      FROM invoices WHERE status = 'final'
  ), rechnungspaare AS (
    SELECT r.id AS original, s.id AS storno
      FROM rechnungen r JOIN rechnungen s ON s.corrects_id = r.id
      WHERE r.kind <> 'storno' AND s.kind = 'storno'
        AND r.anfang >= von AND s.anfang >= von
        AND (bis IS NULL OR (r.ende <= bis AND s.ende <= bis))
        AND (s.net, s.tax, s.gross) = (-r.net, -r.tax, -r.gross)
  ), stornierte_rechnungen AS (
    SELECT original AS id FROM rechnungspaare UNION ALL SELECT storno FROM rechnungspaare
  ), buchungspaare AS (
    -- Eine Gegenbuchung verweist direkt auf das Original. Ein Storno der Gegenbuchung
    -- oder mehrere Verweise auf dasselbe Original ergeben kein eindeutiges Paar.
    SELECT ARRAY[b.id, g.id] AS ids
      FROM journal_entries b JOIN journal_entries g ON g.reverses_id = b.id
      WHERE b.reverses_id IS NULL AND b.date >= von AND g.date >= von
        AND (bis IS NULL OR (b.date <= bis AND g.date <= bis))
        AND b.locked_at IS NOT NULL AND g.locked_at IS NOT NULL
        AND NOT EXISTS (SELECT FROM journal_entries z WHERE z.reverses_id = b.id AND z.id <> g.id)
        AND NOT EXISTS (SELECT FROM journal_entries z WHERE z.reverses_id = g.id)
    UNION ALL
    -- Rechnung und Storno buchen jeweils unter ihrer eigenen ID, ohne reverses_id.
    SELECT array_agg(b.id)
      FROM rechnungspaare p JOIN journal_entries b ON b.source_type = 'invoice' AND b.source_id IN (p.original, p.storno)
      GROUP BY p.original
      HAVING min(b.date) >= von AND (bis IS NULL OR max(b.date) <= bis) AND bool_and(b.locked_at IS NOT NULL)
  ), ausgeglichen AS (
    -- Ein Verweis allein beweist an der App vorbei noch keine Gegenbuchung.
    SELECT unnest(p.ids) AS id FROM buchungspaare p
      WHERE NOT EXISTS (
        SELECT FROM journal_entries b JOIN journal_lines l ON l.entry_id = b.id
          WHERE b.id = ANY(p.ids)
          GROUP BY b.kontenrahmen, l.account, l.tax_code
          HAVING sum(l.debit) <> sum(l.credit) OR sum(l.basis) <> 0
      )
  )
  SELECT tag, grund FROM (
    SELECT max(b.date) AS tag,
        CASE WHEN nur_steuerlich THEN 'eine Buchung mit Steuer oder auf einem Erlöskonto' ELSE 'eine Buchung' END AS grund
      FROM journal_entries b
      WHERE (von IS NULL OR b.date >= von) AND (bis IS NULL OR b.date <= bis)
        AND (NOT nur_steuerlich OR EXISTS (
          SELECT FROM journal_lines l WHERE l.entry_id = b.id AND haben_buchungszeile_steuerlich(b.kontenrahmen, l.account, l.tax_code)))
        AND NOT EXISTS (SELECT FROM ausgeglichen a WHERE a.id = b.id)
    UNION ALL
    SELECT max(r.ende),
        CASE WHEN nur_steuerlich THEN 'eine festgeschriebene Rechnung mit Umsatzsteuer' ELSE 'eine festgeschriebene Rechnung' END
      FROM rechnungen r
      WHERE (von IS NULL OR r.ende >= von) AND (bis IS NULL OR r.anfang <= bis)
        -- Auch je Satz ausgewiesene Steuer, die sich in der Summe zu 0 aufhebt
        AND (NOT nur_steuerlich OR r.tax <> 0
          OR EXISTS (SELECT FROM invoice_lines l WHERE l.invoice_id = r.id AND l.tax_rate <> 0 AND l.net <> 0))
        AND NOT EXISTS (SELECT FROM stornierte_rechnungen s WHERE s.id = r.id)
    UNION ALL
    SELECT max(ende), 'eine gesendete Voranmeldung' FROM (
      SELECT make_date(year, CASE WHEN month > 40 THEN (month - 40) * 3 - 2 ELSE month END, 1) AS anfang,
             (make_date(year, CASE WHEN month > 40 THEN (month - 40) * 3 ELSE month END, 1)
               + interval '1 month' - interval '1 day')::date AS ende
        FROM vat_returns WHERE status = 'sent'
    ) v WHERE (von IS NULL OR ende >= von) AND (bis IS NULL OR anfang <= bis)
    UNION ALL
    -- Den Vorsteuerabzug entscheidet der Stand beim Bezug der Leistung (Abschn. 15.1 Abs. 5 UStAE), nicht der Buchungstag:
    -- Ein Beleg mit Vorsteuer über eine Leistung in dieser Zeit sähe als Kleinunternehmer auch dann anders aus, wenn er
    -- erst danach gebucht ist. Ein stornierter Beleg zählt nicht.
    SELECT max(coalesce(d.service_to, d.service_from, d.document_date)), 'ein gebuchter Beleg mit Vorsteuer'
      FROM documents d
      WHERE nur_steuerlich AND d.status = 'gebucht' AND d.vorsteuer_abzug
        AND (von IS NULL OR coalesce(d.service_to, d.service_from, d.document_date) >= von)
        AND (bis IS NULL OR coalesce(d.service_to, d.service_from, d.document_date) <= bis)
        AND EXISTS (
          SELECT FROM journal_entries b JOIN journal_lines l ON l.entry_id = b.id
            WHERE b.source_type = 'document' AND b.source_id = d.id
              AND haben_buchungszeile_steuerlich(b.kontenrahmen, l.account, l.tax_code))
        AND NOT EXISTS (SELECT FROM document_cancellations c WHERE c.document_id = d.id)
  ) x WHERE tag IS NOT NULL ORDER BY tag DESC LIMIT 1
$$;
--> statement-breakpoint
-- Aus 0499, mit dem Weg ohne früheren Kleinunternehmer.
CREATE OR REPLACE FUNCTION haben_check_company_settings() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  this_year integer;
  heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
  letzter kleinunternehmer_changes;
  wechsel date;
  von date;
BEGIN
  IF NOT NEW.kleinunternehmer AND NEW.regelbesteuerung_ab IS DISTINCT FROM OLD.regelbesteuerung_ab THEN
    PERFORM haben_lock_audit_chain();
    IF NEW.regelbesteuerung_ab > heute THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Der Tag % liegt in der Zukunft.', NEW.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT isfinite(NEW.regelbesteuerung_ab) OR NEW.regelbesteuerung_ab < '0001-01-01' THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Der Tag % ist ungültig.', NEW.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.regelbesteuerung_ab IS NULL THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Ein angegebener Tag (%) lässt sich nicht entfernen, nur verschieben.', OLD.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO letzter FROM kleinunternehmer_changes WHERE kleinunternehmer ORDER BY id DESC LIMIT 1;
    IF letzter.id IS NULL AND NOT OLD.kleinunternehmer THEN
      -- Nie Kleinunternehmer (#3540): Vor dem Wechsel gilt durch den Tag der Kleinunternehmer, ab ihm wie bisher die
      -- Regelbesteuerung. Geprüft werden nur die Tage, deren Stand sich ändert. Den bisherigen Tag kennt nach Löschen und
      -- Neuanlegen der Firmendaten noch der Verlauf.
      wechsel := coalesce(OLD.regelbesteuerung_ab, (
        SELECT effective_date FROM kleinunternehmer_changes WHERE explicit_date ORDER BY id DESC LIMIT 1));
      IF NEW.regelbesteuerung_ab < wechsel THEN
        -- Kleinunternehmer wird zur Regelbesteuerung: Alles Festgehaltene sperrt
        IF EXISTS (SELECT FROM haben_regelbesteuerung_festgehalten(NEW.regelbesteuerung_ab, wechsel - 1)) THEN
          RAISE EXCEPTION 'Regelbesteuerung ab: Ab dem % ist unter dem bisherigen Stand schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', NEW.regelbesteuerung_ab
            USING ERRCODE = 'check_violation';
        END IF;
      -- Regelbesteuerung wird zum Kleinunternehmer: Nur was dann anders aussähe, sperrt
      ELSIF EXISTS (SELECT FROM haben_regelbesteuerung_festgehalten(wechsel, NEW.regelbesteuerung_ab - 1, true)) THEN
        RAISE EXCEPTION 'Regelbesteuerung ab: Vor dem % galt bisher die Regelbesteuerung, und darunter ist schon gebucht (mit Steuer oder auf einem Erlöskonto), eine Rechnung mit Umsatzsteuer festgeschrieben oder eine Voranmeldung gesendet.', NEW.regelbesteuerung_ab
          USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      IF NEW.regelbesteuerung_ab <= letzter.effective_date
         AND EXISTS (SELECT 1 FROM kleinunternehmer_changes WHERE id < letzter.id AND NOT kleinunternehmer AND source <> 'reset') THEN
        RAISE EXCEPTION 'Regelbesteuerung ab: Der % liegt nicht nach dem letzten Wechsel zum Kleinunternehmer am %.', NEW.regelbesteuerung_ab, letzter.effective_date
          USING ERRCODE = 'check_violation';
      END IF;
      -- Ohne den bisherigen Tag (auch nach Löschen und Neuanlegen) gilt vorsichtshalber der früheste
      -- gespeicherte Wechsel zur Regelbesteuerung seit dem letzten Einschalten, einschließlich Berichtigungen.
      IF NOT OLD.kleinunternehmer THEN
        wechsel := coalesce(OLD.regelbesteuerung_ab, (
          SELECT min(effective_date) FROM kleinunternehmer_changes WHERE id > letzter.id AND NOT kleinunternehmer));
      END IF;
      von := least(NEW.regelbesteuerung_ab, wechsel);
      IF EXISTS (SELECT FROM haben_regelbesteuerung_festgehalten(von, NULL)) THEN
        RAISE EXCEPTION 'Regelbesteuerung ab: Ab dem % ist unter dem bisherigen Stand schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', von
          USING ERRCODE = 'check_violation';
      END IF;
      -- Am selben Tag wieder ausgeschaltet: Der Tag änderte auch die Zeit davor.
      IF (letzter.id IS NULL OR wechsel <= letzter.effective_date) AND OLD.regelbesteuerung_ab IS NULL
         AND EXISTS (SELECT FROM haben_regelbesteuerung_festgehalten(NULL, NEW.regelbesteuerung_ab - 1)) THEN
        RAISE EXCEPTION 'Regelbesteuerung ab: Vor dem % galt bisher die Regelbesteuerung, und darunter ist schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', NEW.regelbesteuerung_ab
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  IF NEW.kontenrahmen IS NOT DISTINCT FROM OLD.kontenrahmen
     AND NEW.versteuerung IS NOT DISTINCT FROM OLD.versteuerung
     AND NOT (NEW.kleinunternehmer AND NOT OLD.kleinunternehmer) THEN
    RETURN NEW;
  END IF;
  PERFORM haben_lock_audit_chain();
  this_year := extract(year FROM heute)::integer;
  IF EXISTS (SELECT 1 FROM journal_entries WHERE date >= make_date(this_year, 1, 1)) THEN
    RAISE EXCEPTION 'Im Jahr % gibt es schon Buchungen. Kontenrahmen, Versteuerung und Kleinunternehmer lassen sich nur zum Jahreswechsel umstellen, bevor im neuen Jahr gebucht wird.', this_year
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
