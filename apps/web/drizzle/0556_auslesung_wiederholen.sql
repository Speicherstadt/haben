-- Erneut auslesen nach einer Wartezeit (#3627): company.extraction_retry_minutes/_attempts, documents.extraction_attempt und
-- extraction_retry_at; ohne set_config stünde die neue seal_formats-Zeile ohne Akteur im Audit-Log.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();--> statement-breakpoint
-- 0555 ändert company in derselben Transaktion; solange der aufgeschobene Trigger dazu aussteht, lehnt PostgreSQL ALTER TABLE ab
SET CONSTRAINTS company_transition_complete IMMEDIATE;--> statement-breakpoint
SET CONSTRAINTS company_transition_complete DEFERRED;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "extraction_retry_minutes" smallint;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "extraction_retry_attempts" smallint;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "extraction_attempt" smallint;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "extraction_retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "company" ADD CONSTRAINT "company_extraction_retry" CHECK (("company"."extraction_retry_minutes" is null and "company"."extraction_retry_attempts" is null) or ("company"."extraction_retry_minutes" is not null and "company"."extraction_retry_attempts" is not null and "company"."extraction_retry_minutes" between 1 and 1440 and "company"."extraction_retry_attempts" between 2 and 10));--> statement-breakpoint
-- Neue Spalten an documents: Format 6 liest sie, mit denselben Teilen wie Format 5 (0554). Festgeschriebene Belege behalten
-- NULL; ihre Siegel bleiben im bisherigen Format (docs/entwicklung.md, Versiegelte Tabellen ändern).
DO $$
DECLARE
  spec jsonb := jsonb_build_object('art', 'documents', 'tabelle', 'documents', 'teile', jsonb_build_array(
    jsonb_build_object('tabelle', 'document_amounts', 'fk', 'document_id', 'reihenfolge', jsonb_build_array('id')),
    jsonb_build_object('tabelle', 'document_splits', 'fk', 'document_id', 'reihenfolge', jsonb_build_array('position'))));
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_documents_6', spec);
  PERFORM haben_seal_format('documents', 'haben_doc_documents_6', haben_seal_paths('documents', spec));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
