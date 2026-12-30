CREATE TABLE "manual_dispatches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"sent_on" date NOT NULL,
	"channel" text NOT NULL,
	"note" text,
	CONSTRAINT "manual_dispatches_invoice_id_unique" UNIQUE("invoice_id"),
	CONSTRAINT "manual_dispatches_channel" CHECK ("manual_dispatches"."channel" in ('email', 'post', 'personal', 'other')),
	CONSTRAINT "manual_dispatches_note" CHECK (length(btrim("manual_dispatches"."note")) > 0)
);
--> statement-breakpoint
ALTER TABLE "manual_dispatches" ADD CONSTRAINT "manual_dispatches_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;