ALTER TABLE "invoices" ADD COLUMN "grouped_numbering" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "grouped_numbering" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD COLUMN "grouped_numbering" boolean DEFAULT false NOT NULL;