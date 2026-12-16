-- Regelbesteuerung ab (#2772): Der Tag, ab dem nach dem Kleinunternehmer die Regelbesteuerung gilt, deutet den Stand
-- rückwirkend um. Wie die Jahressperre in 0065 sperrt die Datenbank, was sich ändert, auch an der App vorbei; die App
-- prüft dasselbe genau aus dem Verlauf und nennt den frühesten möglichen Tag (auswertungen/regelbesteuerung-ab.ts).
-- Abgelehnt wird ein Tag in der Zukunft und jeder, der Tage trifft, an denen unter dem bisherigen Stand schon etwas
-- festgehalten ist: eine Buchung, eine festgeschriebene Rechnung (Rechnungs- oder Leistungsdatum) oder eine gesendete
-- Voranmeldung.
--
-- Welche Tage sich ändern, folgt packages/core/src/kleinunternehmer-stand.ts (kleinunternehmerVerlauf):
-- - ab dem früheren von neuem und bisherigem Wechsel W; ohne angegebenen Tag ist W der Tag der Umstellung im Protokoll;
-- - davor nur, wenn bisher nie Kleinunternehmer und ohne Tag: dann alles vor dem Tag.
-- Ein Tag, der nicht nach dem Beginn K des letzten Kleinunternehmer-Abschnitts liegt, beträfe einen früheren Wechsel und
-- wird abgelehnt (letztesEinschalten), wenn davor eine Regelbesteuerung gespeichert war. Welche Einträge im Protokoll
-- zählen, entscheidet haben_kleinunternehmer_eintrag wie kleinunternehmerStand (stammdaten/kleinunternehmer-verlauf.ts).
-- Einen angegebenen Tag zu entfernen lehnt die Datenbank ab wie die App (regelbesteuerungAbNach): Danach zählte der Tag
-- der Umstellung als Wechsel. Beim Anlegen der Firmendaten gibt es keinen Tag; sonst ließe er sich über Löschen und neu
-- Anlegen an dieser Sperre vorbei setzen.
-- Beide Triggerfunktionen bekommen den festen Suchpfad wie in 0455_audit_nur_trigger; CREATE OR REPLACE verwirft ihn
-- sonst (https://www.postgresql.org/docs/18/sql-createfunction.html). Die Hilfsfunktionen laufen nur aus ihnen heraus und
-- erben ihn dort. In audit_log, audit_chain oder seals schreibt keine, also kein SECURITY DEFINER.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
-- Ob zwischen lo (einschließlich) und hi (ausschließlich) etwas festgehalten ist; null heißt offen
CREATE OR REPLACE FUNCTION haben_regelbesteuerung_festgehalten(lo date, hi date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM journal_entries
                 WHERE (lo IS NULL OR date >= lo) AND (hi IS NULL OR date < hi))
      OR EXISTS (SELECT 1 FROM invoices WHERE status = 'final'
                 AND (lo IS NULL OR greatest(issue_date, coalesce(service_to, service_date, issue_date)) >= lo)
                 AND (hi IS NULL OR least(issue_date, coalesce(service_from, service_date, issue_date)) < hi))
      OR EXISTS (SELECT 1 FROM vat_returns WHERE status = 'sent'
                 AND (lo IS NULL OR (make_date(year, CASE WHEN month > 40 THEN (month - 40) * 3 ELSE month END, 1)
                                     + interval '1 month' - interval '1 day')::date >= lo)
                 AND (hi IS NULL OR make_date(year, CASE WHEN month > 40 THEN (month - 40) * 3 - 2 ELSE month END, 1) < hi))
$$;
--> statement-breakpoint
-- Was ein Eintrag im Protokoll der Firmendaten für den Kleinunternehmer-Verlauf ist, wie kleinunternehmerStand und
-- defaultCompanyAudit (stammdaten/kleinunternehmer-verlauf.ts): 'vorgabe' (unbestätigte Erstanlage, zählt nur, wenn vor
-- der Einrichtung gebucht wurde), 'einstellung' (zählt) oder null (Verwaltungsupdate ohne bestätigte Firmendaten)
CREATE OR REPLACE FUNCTION haben_kleinunternehmer_eintrag(aktion text, akteur text, alt jsonb, neu jsonb) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN jsonb_typeof(neu->'kleinunternehmer') IS DISTINCT FROM 'boolean' THEN NULL
    WHEN aktion = 'INSERT' AND neu->>'kleinunternehmer' = 'false'
         AND CASE WHEN neu ? 'firmendaten_gespeichert_at' THEN neu->'firmendaten_gespeichert_at' = 'null'::jsonb
                  ELSE akteur = 'system:setup' AND neu->>'name' = '' END THEN 'vorgabe'
    WHEN NOT neu ? 'firmendaten_gespeichert_at'
         OR aktion = 'INSERT'
         OR alt->'kleinunternehmer' IS DISTINCT FROM neu->'kleinunternehmer'
         OR coalesce(neu->'regelbesteuerung_ab', 'null'::jsonb) IS DISTINCT FROM coalesce(alt->'regelbesteuerung_ab', 'null'::jsonb)
         OR (neu->'firmendaten_gespeichert_at' <> 'null'::jsonb
             AND neu->'firmendaten_gespeichert_at' IS DISTINCT FROM alt->'firmendaten_gespeichert_at') THEN 'einstellung'
  END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_check_company_regelbesteuerung_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.regelbesteuerung_ab IS NOT NULL THEN
    RAISE EXCEPTION 'Regelbesteuerung ab: Der Tag lässt sich nur in gespeicherten Firmendaten angeben, nicht beim Anlegen.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER company_regelbesteuerung_insert BEFORE INSERT ON company
  FOR EACH ROW EXECUTE FUNCTION haben_check_company_regelbesteuerung_insert();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_check_company_settings() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  this_year integer;
  heute date;
  k_tag date;
  k_seq bigint;
  wechsel date;
  von date;
  regel_davor boolean;
  erst_seq bigint;
  benutzt boolean;
BEGIN
  heute := (now() AT TIME ZONE 'Europe/Berlin')::date;
  IF NOT NEW.kleinunternehmer
     AND (NEW.regelbesteuerung_ab IS DISTINCT FROM OLD.regelbesteuerung_ab
          OR (OLD.kleinunternehmer AND NEW.regelbesteuerung_ab IS NOT NULL)) THEN
    PERFORM haben_lock_audit_chain();
    IF NEW.regelbesteuerung_ab > heute THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Der Tag % liegt in der Zukunft.', NEW.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    -- Nur endliche Tage nach Christus: die App liest den Tag als JJJJ-MM-TT (kleinunternehmer-verlauf.ts, aenderungAus)
    IF NOT isfinite(NEW.regelbesteuerung_ab) OR NEW.regelbesteuerung_ab < '0001-01-01' THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Der Tag % ist ungültig.', NEW.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    -- K: Beginn des letzten Kleinunternehmer-Abschnitts
    SELECT (a.at AT TIME ZONE 'Europe/Berlin')::date, a.seq INTO k_tag, k_seq FROM audit_log a
      WHERE a.table_name = 'company' AND a.new_value->>'kleinunternehmer' = 'true'
        AND coalesce(a.old_value->>'kleinunternehmer', 'false') = 'false'
      ORDER BY a.seq DESC LIMIT 1;
    IF NEW.regelbesteuerung_ab IS NULL THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Ein angegebener Tag (%) lässt sich nicht entfernen, nur verschieben.', OLD.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.kleinunternehmer THEN
      wechsel := NULL;
    ELSE
      -- W: der bisherige Wechsel. Ohne angegebenen Tag der früheste, den ein Eintrag ohne Kleinunternehmer nach K nennt
      -- (sein Tag, sonst der Zeitpunkt der Umstellung), auch wenn die Firmendaten dazwischen gelöscht und ohne Tag neu
      -- angelegt wurden; früher als im Verlauf der App kann W so werden, später nicht
      wechsel := coalesce(OLD.regelbesteuerung_ab, (
        SELECT min(coalesce((a.new_value->>'regelbesteuerung_ab')::date, (a.at AT TIME ZONE 'Europe/Berlin')::date))
          FROM audit_log a
          WHERE a.table_name = 'company' AND a.seq > k_seq AND a.new_value->>'kleinunternehmer' = 'false'));
    END IF;
    von := LEAST(NEW.regelbesteuerung_ab, wechsel);
    -- Regelbesteuerung vor K aus den Einträgen, die auch der Verlauf der App zählt; die unbestätigte Erstanlage nur, wenn
    -- vor der ersten Einstellung gebucht, festgeschrieben oder gesendet wurde (kleinunternehmerStand: used)
    SELECT min(a.seq) INTO erst_seq FROM audit_log a
      WHERE a.table_name = 'company' AND haben_kleinunternehmer_eintrag(a.action, a.actor, a.old_value, a.new_value) = 'einstellung';
    benutzt := erst_seq IS NOT NULL AND EXISTS (
      SELECT 1 FROM audit_log a WHERE a.seq < erst_seq
        AND (a.table_name IN ('journal_entries', 'cash_entries')
             OR (a.table_name = 'invoices' AND a.new_value->>'status' = 'final')
             OR (a.table_name = 'documents' AND a.new_value->>'status' = 'gebucht')
             OR (a.table_name = 'vat_returns' AND a.new_value->>'status' = 'sent')));
    regel_davor := k_tag IS NOT NULL AND EXISTS (
      SELECT 1 FROM audit_log a
        WHERE a.table_name = 'company' AND a.seq < k_seq AND a.new_value->>'kleinunternehmer' = 'false'
          AND CASE haben_kleinunternehmer_eintrag(a.action, a.actor, a.old_value, a.new_value)
                WHEN 'einstellung' THEN true WHEN 'vorgabe' THEN benutzt ELSE false END);
    IF regel_davor AND NEW.regelbesteuerung_ab <= k_tag THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Der % liegt nicht nach dem letzten Wechsel zum Kleinunternehmer am %.', NEW.regelbesteuerung_ab, k_tag
        USING ERRCODE = 'check_violation';
    END IF;
    IF haben_regelbesteuerung_festgehalten(von, NULL) THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Ab dem % ist unter dem bisherigen Stand schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', von
        USING ERRCODE = 'check_violation';
    END IF;
    -- Davor ändert sich nur, wenn es bisher weder Kleinunternehmer noch einen Tag gab: Mit bisherigem Tag A wechselt nur
    -- die Zeit zwischen A und dem neuen Tag, die die Prüfung ab `von` schon abdeckt. Am Tag von K wieder ausgeschaltet
    -- (W <= K), fällt der Abschnitt im Verlauf der App weg, und der neue Tag deutet die Zeit davor ebenso um
    IF (k_tag IS NULL OR wechsel <= k_tag) AND OLD.regelbesteuerung_ab IS NULL
       AND haben_regelbesteuerung_festgehalten(NULL, NEW.regelbesteuerung_ab) THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Vor dem % galt bisher die Regelbesteuerung, und darunter ist schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', NEW.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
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
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
