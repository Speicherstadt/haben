CREATE TABLE "reserved_ledger_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"role" text NOT NULL,
	"number" integer NOT NULL,
	"source" text NOT NULL,
	"partner_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reserved_ledger_accounts_role" CHECK ("reserved_ledger_accounts"."role" in ('debitor', 'kreditor'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "reserved_ledger_accounts_number" ON "reserved_ledger_accounts" USING btree ("role","number");