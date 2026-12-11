-- Auch beim Versionssprung darf zwischen Prüfung und Entfernen kein alter Prozentwert mehr hinzukommen.
LOCK TABLE "recurring_documents" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM recurring_documents WHERE private_share <> 0) THEN
    RAISE EXCEPTION 'Dauerbelege enthalten noch Privatanteile in Prozent. Zuerst Haben 0.17.0 oder 0.18.0 mit diesem Datenbestand einmal starten, dann das Update wiederholen.';
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "recurring_documents" DROP CONSTRAINT "recurring_documents_private_share";--> statement-breakpoint
ALTER TABLE "recurring_documents" DROP COLUMN "private_share";