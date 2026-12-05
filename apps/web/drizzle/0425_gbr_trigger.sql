-- GbR (#639): Gesellschafter und Verteilungsschlüssel dürfen berichtigt werden. Das Änderungsprotokoll hält die frühere Eingabe fest.
CREATE TRIGGER gbr_partners_audit AFTER INSERT OR UPDATE OR DELETE ON gbr_partners
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER gbr_partners_no_truncate BEFORE TRUNCATE ON gbr_partners
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER gbr_shares_audit AFTER INSERT OR UPDATE OR DELETE ON gbr_shares
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER gbr_shares_no_truncate BEFORE TRUNCATE ON gbr_shares
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
