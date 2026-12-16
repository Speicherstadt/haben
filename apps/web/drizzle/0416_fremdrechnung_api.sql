ALTER TABLE "inbox_outgoing" ADD COLUMN "herkunft" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
ALTER TABLE "inbox_outgoing" ADD COLUMN "angaben" jsonb;