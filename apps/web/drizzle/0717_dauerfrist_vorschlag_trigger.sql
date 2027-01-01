-- „Nicht mehr vorschlagen“ am Hinweis auf die Dauerfristverlängerung (#4345): steht im Audit-Log. Kein TRUNCATE, das liefe am
-- Audit-Log vorbei. Die Tabelle liegt außerhalb jedes Siegels.
CREATE TRIGGER vat_extension_dismissals_audit AFTER INSERT OR UPDATE OR DELETE ON vat_extension_dismissals
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER vat_extension_dismissals_no_truncate BEFORE TRUNCATE ON vat_extension_dismissals
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
