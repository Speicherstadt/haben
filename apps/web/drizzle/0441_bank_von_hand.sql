CREATE TABLE "bank_manual_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"reverses_id" uuid,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_manual_entry_references" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_manual_entry_references_reference" CHECK (length("bank_manual_entry_references"."reference") <= 200)
);
--> statement-breakpoint
ALTER TABLE "bank_manual_entries" ADD CONSTRAINT "bank_manual_entries_transaction_id_bank_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."bank_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_manual_entries" ADD CONSTRAINT "bank_manual_entries_reverses_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."bank_manual_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_manual_entry_references" ADD CONSTRAINT "bank_manual_entry_references_entry_id_bank_manual_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."bank_manual_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_manual_entries_transaction" ON "bank_manual_entries" USING btree ("transaction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_manual_entries_reverses" ON "bank_manual_entries" USING btree ("reverses_id");--> statement-breakpoint
CREATE INDEX "bank_manual_entry_references_entry" ON "bank_manual_entry_references" USING btree ("entry_id","created_at");