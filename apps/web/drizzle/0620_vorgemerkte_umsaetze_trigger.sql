-- Vorgemerkte Umsätze (#1394): Der Abruf legt sie an und löscht sie, jede Fassung steht im Audit-Log. Kein TRUNCATE, das liefe
-- am Audit-Log vorbei. Die Tabelle liegt außerhalb jedes Siegels.
CREATE TRIGGER bank_pending_transactions_audit AFTER INSERT OR UPDATE OR DELETE ON bank_pending_transactions
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER bank_pending_transactions_no_truncate BEFORE TRUNCATE ON bank_pending_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
