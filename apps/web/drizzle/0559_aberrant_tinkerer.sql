ALTER TABLE "company" ADD COLUMN "quote_counter_monthly" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "order_confirmation_counter_monthly" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "delivery_note_counter_monthly" boolean DEFAULT false NOT NULL;