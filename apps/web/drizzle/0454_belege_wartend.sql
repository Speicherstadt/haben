ALTER TYPE "public"."document_status" ADD VALUE 'wartend';--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "gbr_partner_number" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "wartend_von" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "wartend_fehler" text;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_gbr_partner_number_gbr_partners_id_fk" FOREIGN KEY ("gbr_partner_number") REFERENCES "public"."gbr_partners"("id") ON DELETE no action ON UPDATE no action;