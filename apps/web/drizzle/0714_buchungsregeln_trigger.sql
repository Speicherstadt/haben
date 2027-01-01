-- Eigene Buchungsregeln für Zahlungen (#4497): Anlegen, Ändern, Deaktivieren und Löschen stehen im Änderungsprotokoll.
-- Die Kontengeltung ist Teil der Regel und wird mitprotokolliert. Kein TRUNCATE, das liefe am Audit-Log vorbei.
CREATE TRIGGER bank_booking_rules_audit AFTER INSERT OR UPDATE OR DELETE ON bank_booking_rules
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER bank_booking_rules_no_truncate BEFORE TRUNCATE ON bank_booking_rules
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER bank_booking_rule_accounts_audit AFTER INSERT OR DELETE ON bank_booking_rule_accounts
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER bank_booking_rule_accounts_no_truncate BEFORE TRUNCATE ON bank_booking_rule_accounts
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();