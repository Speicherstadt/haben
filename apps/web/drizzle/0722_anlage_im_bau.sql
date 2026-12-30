-- Anlage im Bau (#3466): assets.construction_account, construction_start und completion_entry_id; ohne set_config stünde die neue
-- seal_formats-Zeile ohne Akteur im Audit-Log.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "construction_account" text;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "construction_start" date;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "completion_entry_id" uuid;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_completion_entry_fk" FOREIGN KEY ("completion_entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_completion_construction" CHECK ("assets"."completion_entry_id" is null or "assets"."construction_account" is not null);--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_construction_start" CHECK (("assets"."construction_account" is null) = ("assets"."construction_start" is null));--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_construction_account" CHECK ("assets"."completion_entry_id" is not null or "assets"."construction_account" is null or "assets"."account" = "assets"."construction_account");--> statement-breakpoint
-- Format 3 der Anlage liest dieselben Spalten wie Format 2 (0585) und die drei neuen; sie stehen vor der ersten AfA fest
-- (haben_reject_booked_asset, 0723). Gebuchte Anlagen behalten NULL, ihre Siegel bleiben im bisherigen Format
-- (docs/entwicklung-migrationen.md, Versiegelte Tabellen ändern).
DO $$
DECLARE
  anlagen jsonb := jsonb_build_object('art', 'assets', 'tabelle', 'assets', 'spalten', jsonb_build_array('id', 'kind', 'method',
    'account', 'acquisition_date', 'cost', 'useful_life_months', 'document_id', 'document_asset_number', 'opening_date',
    'opening_book_value', 'opening_entry_id', 'private_use', 'degressive_rate', 'memo_value', 'kost1_id', 'kost2_id',
    'construction_account', 'construction_start', 'completion_entry_id'));
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_assets_3', anlagen);
  PERFORM haben_seal_format('assets', 'haben_doc_assets_3', haben_seal_paths('assets', anlagen));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
