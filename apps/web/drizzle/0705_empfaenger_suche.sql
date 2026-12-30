-- Empfänger hinter einem Sammelkontakt für die Suche (#4484): nur ein Index, keine Spalte und keine Datenänderung
SELECT haben_migration_begin();--> statement-breakpoint
CREATE INDEX "invoices_empfaenger_name_trgm_idx" ON "invoices" USING gin (haben_unaccent("buyer" -> 'empfaenger' ->> 'name') gin_trgm_ops);--> statement-breakpoint
SELECT haben_migration_check();
