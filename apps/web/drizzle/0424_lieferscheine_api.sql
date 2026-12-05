ALTER TABLE "delivery_note_drafts" ADD COLUMN "delivery_address" jsonb;--> statement-breakpoint
ALTER TABLE "delivery_note_drafts" ADD COLUMN "external_source" text;--> statement-breakpoint
ALTER TABLE "delivery_note_drafts" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD COLUMN "external_source" text;--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD COLUMN "external_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_note_drafts_external_ref" ON "delivery_note_drafts" USING btree ("external_source","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_notes_external_ref" ON "delivery_notes" USING btree ("external_source","external_id");--> statement-breakpoint
ALTER TABLE "delivery_note_drafts" ADD CONSTRAINT "delivery_note_drafts_external_ref_pair" CHECK (("delivery_note_drafts"."external_source" is null) = ("delivery_note_drafts"."external_id" is null));--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD CONSTRAINT "delivery_notes_external_ref_pair" CHECK (("delivery_notes"."external_source" is null) = ("delivery_notes"."external_id" is null));