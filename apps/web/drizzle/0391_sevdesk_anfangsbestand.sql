CREATE TABLE "bank_opening_balances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bank_account_id" uuid NOT NULL,
	"cutoff" date NOT NULL,
	"amount" integer NOT NULL,
	"kind" text NOT NULL,
	"suggested" integer,
	"source" text NOT NULL,
	"note" text,
	"decided_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_opening_balances_kind" CHECK ("bank_opening_balances"."kind" in ('confirmed', 'set'))
);
--> statement-breakpoint
CREATE TABLE "sevdesk_check_account_balances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"check_account_id" text NOT NULL,
	"day" date NOT NULL,
	"balance" integer NOT NULL,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_opening_balances" ADD CONSTRAINT "bank_opening_balances_bank_account_id_bank_accounts_id_fk" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sevdesk_check_account_balances" ADD CONSTRAINT "sevdesk_check_account_balances_import_id_lexoffice_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."lexoffice_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_opening_balances_account" ON "bank_opening_balances" USING btree ("bank_account_id","cutoff");--> statement-breakpoint
CREATE UNIQUE INDEX "sevdesk_check_account_balances_run" ON "sevdesk_check_account_balances" USING btree ("import_id","check_account_id");