CREATE TABLE "legacy_bank_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"account_id" text NOT NULL,
	"account_name" text,
	"account_iban" text,
	"account_kind" text NOT NULL,
	"currency" text NOT NULL,
	"date" date NOT NULL,
	"value_date" date,
	"amount" integer NOT NULL,
	"fee" integer,
	"status" text NOT NULL,
	"counterparty_name" text,
	"counterparty_iban" text,
	"purpose" text,
	"transfer_id" text,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "legacy_bank_transactions" ADD CONSTRAINT "legacy_bank_transactions_import_id_lexoffice_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."lexoffice_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "legacy_bank_transactions_source_external" ON "legacy_bank_transactions" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "legacy_bank_transactions_date" ON "legacy_bank_transactions" USING btree ("date");