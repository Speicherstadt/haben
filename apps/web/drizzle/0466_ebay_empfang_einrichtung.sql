CREATE TABLE "ebay_deletion_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"connection_id" uuid,
	CONSTRAINT "ebay_deletion_settings_single_row" CHECK ("ebay_deletion_settings"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "ebay_deletion_settings" ADD CONSTRAINT "ebay_deletion_settings_connection_id_psp_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."psp_connections"("id") ON DELETE set null ON UPDATE no action;