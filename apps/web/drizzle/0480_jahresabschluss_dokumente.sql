-- Jahresabschluss (#3097). Das Format v1 bindet je Buchung die ID, das Siegelformat und den SHA-256 des
-- Dokuments (0479). BEGIN ATOMIC folgt auch dem Umbenennen von Datum und ID.
-- https://www.postgresql.org/docs/19/sql-createfunction.html (sql_body)
-- https://www.postgresql.org/docs/19/functions-aggregate.html (string_agg)
-- Nur über gespeicherte Dokumente zu rechnen würde Änderungen am Journal übersehen. Deshalb bei jedem
-- Aufruf der Abgleich mit den Tabellen im jeweiligen Format. Ein fehlender oder abweichender Teil macht
-- den ganzen Prüfwert ungültig (NULL). string_agg allein ließe ihn aus.
CREATE FUNCTION haben_year_document_digest(y integer, OUT entries integer, OUT digest text)
LANGUAGE sql STABLE SET search_path = public, pg_temp
BEGIN ATOMIC
  WITH documents AS MATERIALIZED (
    SELECT e.id, e.date, s.format, s.columns, s.digest AS seal, d.body,
           encode(sha256(convert_to(d.body, 'UTF8')), 'hex') AS hash,
           CASE WHEN f.builder IS NOT NULL AND d.body IS NOT NULL AND e.locked_at IS NOT NULL
                THEN haben_seal_build(f.builder, e.id) END AS doc
      FROM journal_entries e
      LEFT JOIN seals s ON s.table_name = 'journal_entries' AND s.row_id = e.id
      LEFT JOIN seal_documents d ON d.seal_id = s.id
      LEFT JOIN seal_formats f ON f.table_name = s.table_name AND f.format = s.format
     WHERE e.date >= make_date($1, 1, 1) AND e.date < make_date($1 + 1, 1, 1)
  )
  SELECT count(*)::integer,
         CASE WHEN count(*) = count(*) FILTER (
                WHERE hash = seal AND haben_seal_matches(body, doc, format, columns)
                  -- Alle seit dem ersten Journalsiegel (0063) bis Format 0 ergänzten Spalten hatten
                  -- keinen Standardwert (0191, 0406, 0429). An älteren Buchungen bleiben sie leer.
                  AND (format <> 0 OR NOT EXISTS (
                    SELECT FROM haben_seal_uncovered(doc, columns, haben_seal_legacy_defaults() -> 'journal_entries', '{}', '{}')
                  )))
              -- Spätere Spalten und Kindtabellen je älterem Format einmal prüfen (0479).
              AND NOT EXISTS (
                SELECT FROM (SELECT DISTINCT format FROM documents
                              WHERE format < (SELECT max(format) FROM seal_formats WHERE table_name = 'journal_entries')) f
                  CROSS JOIN LATERAL haben_seal_later_problems('journal_entries', f.format, NULL) p
                  JOIN documents d ON d.id = p.zeile::uuid
              )
              THEN 'v1:' || encode(sha256(convert_to(coalesce(string_agg(
                id::text || ':' || format::text || ':' || hash, ',' ORDER BY date, id), ''), 'UTF8')), 'hex') END
    FROM documents;
END;
--> statement-breakpoint
-- GoBD, BMF-Schreiben vom 28.11.2019, Rz. 108 und 142 Nr. 1 (Änderungen kenntlich machen, Umstellung dokumentieren).
-- Die Abschlüsse selbst bleiben unverändert. Noch mit der alten Funktion aus 0098 nachrechnen und nur
-- bestätigte Werte mit dem neuen Prüfwert verknüpfen. Ein schon beschädigter Abschluss bleibt erkennbar,
-- auch wenn die Buchung bei der Umstellung auf Format 0 bereits verändert war.
INSERT INTO audit_log (actor, table_name, row_id, action, new_value)
SELECT 'system:migration', 'year_closing_digests', c.year::text, 'INSERT',
       jsonb_build_object('year', c.year, 'entries', c.entries, 'digest', c.digest,
         'document_digest', CASE WHEN c.entries = old.entries AND c.digest = old.digest THEN doc.digest END,
         'hinweis', 'Jahresabschluss auf Buchungsdokumente umgestellt (#3097). Ohne neuen Prüfwert war der Abschluss nicht bestätigbar.')
  FROM year_closings c
 CROSS JOIN LATERAL haben_year_digest(c.year) old
 CROSS JOIN LATERAL haben_year_document_digest(c.year) doc
 ORDER BY c.year;
--> statement-breakpoint
-- Nur die erste Bestätigung je Jahr zählt. Ohne Bestätigung kann ein v1-Wert nie dem alten Hexwert
-- gleichen. closingStatus vergleicht weiter mit dem unveränderten Wert in year_closings.
CREATE OR REPLACE FUNCTION haben_year_digest(y integer, OUT entries integer, OUT digest text)
LANGUAGE sql STABLE SET search_path = public, pg_temp
BEGIN ATOMIC
  SELECT d.entries,
         CASE WHEN a.seq IS NULL THEN d.digest
              WHEN a.new_value ->> 'document_digest' = d.digest THEN a.new_value ->> 'digest' END
    FROM haben_year_document_digest($1) d
    LEFT JOIN (
      SELECT seq, new_value
        FROM audit_log
       WHERE table_name = 'year_closing_digests' AND row_id = $1::text
         AND actor = 'system:migration' AND action = 'INSERT'
       ORDER BY seq LIMIT 1
    ) a ON true;
END;
--> statement-breakpoint
-- Neue Abschlüsse verwenden immer v1. Dieselbe Sperre wie in 0098, bevor die Buchungen gelesen werden.
CREATE OR REPLACE FUNCTION haben_close_year() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM haben_lock_audit_chain();
  SELECT d.entries, d.digest INTO NEW.entries, NEW.digest FROM haben_year_document_digest(NEW.year) d;
  IF NEW.digest IS NULL THEN
    RAISE EXCEPTION 'Mindestens eine Buchung für % lässt sich nicht bestätigen. Prüfe das Änderungsprotokoll vor dem Abschluss.', NEW.year
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.closed_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Letzter Aufrufer der Spaltenrechnung war der Jahresabschluss (0479). haben_pick bleibt für Format 0.
DROP FUNCTION haben_seal_digest(text, uuid, jsonb);
--> statement-breakpoint
DROP FUNCTION haben_seal_columns(text);
--> statement-breakpoint
DROP FUNCTION haben_columns(regclass);
