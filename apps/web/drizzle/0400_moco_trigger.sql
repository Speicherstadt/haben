-- Der MOCO-Zugang darf sich ändern; jede Änderung ins Audit-Log (die Funktion lässt den Chiffretext weg), wie 0244 bei FastBill.
CREATE TRIGGER moco_connection_audit AFTER INSERT OR UPDATE OR DELETE ON moco_connection
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
-- Zeilen-Trigger feuern bei TRUNCATE nicht; ohne diesen Trigger leerte TRUNCATE die Tabelle ohne Eintrag im Audit-Log (wie 0201)
CREATE TRIGGER moco_connection_no_truncate BEFORE TRUNCATE ON moco_connection
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
