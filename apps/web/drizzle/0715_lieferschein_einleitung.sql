ALTER TABLE "text_blocks" DROP CONSTRAINT "text_blocks_standard_passt";--> statement-breakpoint
ALTER TABLE "delivery_note_drafts" ADD COLUMN "intro" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "text_blocks" ADD CONSTRAINT "text_blocks_standard_passt" CHECK ("text_blocks"."standard_fuer" is null or "text_blocks"."contact_id" is null);