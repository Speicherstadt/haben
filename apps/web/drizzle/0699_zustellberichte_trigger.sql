-- Unzustellbare Mails (#4222): abhakbar, jede Fassung steht im Audit-Log. Kein TRUNCATE, das liefe am Audit-Log vorbei.
-- Die Tabelle liegt außerhalb jedes Siegels. mail_bounce_state sind Betriebsdaten des stündlichen Laufs und bleibt ohne Audit.
CREATE TRIGGER mail_bounces_audit AFTER INSERT OR UPDATE OR DELETE ON mail_bounces
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER mail_bounces_no_truncate BEFORE TRUNCATE ON mail_bounces
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
