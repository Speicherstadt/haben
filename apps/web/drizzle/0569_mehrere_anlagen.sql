-- Mehrere Anlagegüter je Beleg (#1469): documents.further_assets und document_splits.asset_number, mehrere Anlagen je Beleg;
-- ohne set_config stünde die neue seal_formats-Zeile ohne Akteur im Audit-Log.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();--> statement-breakpoint
ALTER TABLE "assets" DROP CONSTRAINT "assets_document_id_unique";--> statement-breakpoint
ALTER TABLE "document_splits" ADD COLUMN "asset_number" smallint;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "further_assets" jsonb;--> statement-breakpoint
CREATE INDEX "assets_document_id_idx" ON "assets" USING btree ("document_id");--> statement-breakpoint
ALTER TABLE "document_splits" ADD CONSTRAINT "document_splits_asset_number" CHECK ("document_splits"."asset_number" is null or ("document_splits"."asset_number" >= 1 and "document_splits"."category" is not distinct from 'anlage'));--> statement-breakpoint
-- Neue Spalten an documents und document_splits: Format 7 liest sie, mit denselben Teilen wie Format 6 (0556). Festgeschriebene
-- Belege behalten NULL; ihre Siegel bleiben im bisherigen Format (docs/entwicklung.md, Versiegelte Tabellen ändern).
DO $$
DECLARE
  spec jsonb := jsonb_build_object('art', 'documents', 'tabelle', 'documents', 'teile', jsonb_build_array(
    jsonb_build_object('tabelle', 'document_amounts', 'fk', 'document_id', 'reihenfolge', jsonb_build_array('id')),
    jsonb_build_object('tabelle', 'document_splits', 'fk', 'document_id', 'reihenfolge', jsonb_build_array('position'))));
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_documents_7', spec);
  PERFORM haben_seal_format('documents', 'haben_doc_documents_7', haben_seal_paths('documents', spec));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
