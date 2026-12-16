CREATE TABLE "legacy_feed_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"source_updated" text NOT NULL,
	"object_name" text NOT NULL,
	"object_id" text NOT NULL,
	"type_id" text NOT NULL,
	"date" date,
	"text" text,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sevdesk_list_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "legacy_feed_entries" ADD CONSTRAINT "legacy_feed_entries_import_id_lexoffice_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."lexoffice_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sevdesk_list_snapshots" ADD CONSTRAINT "sevdesk_list_snapshots_import_id_lexoffice_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."lexoffice_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "legacy_feed_entries_source_external_version" ON "legacy_feed_entries" USING btree ("source","external_id","source_updated");--> statement-breakpoint
CREATE INDEX "legacy_feed_entries_object" ON "legacy_feed_entries" USING btree ("source","object_name","object_id");--> statement-breakpoint
CREATE INDEX "legacy_feed_entries_date" ON "legacy_feed_entries" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "sevdesk_list_snapshots_import_endpoint" ON "sevdesk_list_snapshots" USING btree ("import_id","endpoint");