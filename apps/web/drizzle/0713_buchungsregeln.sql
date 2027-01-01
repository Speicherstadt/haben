CREATE TABLE "bank_booking_rule_accounts" (
	"rule_id" uuid NOT NULL,
	"bank_account_id" uuid NOT NULL,
	CONSTRAINT "bank_booking_rule_accounts_rule_id_bank_account_id_pk" PRIMARY KEY("rule_id","bank_account_id")
);
--> statement-breakpoint
CREATE TABLE "bank_booking_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"position" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"match_all" boolean DEFAULT true NOT NULL,
	"all_accounts" boolean DEFAULT true NOT NULL,
	"category" text NOT NULL,
	"tax_rate" integer NOT NULL,
	"own_account_id" uuid,
	"conditions" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_booking_rules_position" CHECK ("bank_booking_rules"."position" >= 0),
	CONSTRAINT "bank_booking_rules_tax_rate" CHECK ("bank_booking_rules"."tax_rate" in (0, 700, 1900)),
	CONSTRAINT "bank_booking_rules_conditions" CHECK (jsonb_typeof("bank_booking_rules"."conditions") = 'array' and jsonb_array_length("bank_booking_rules"."conditions") >= 1)
);
--> statement-breakpoint
ALTER TABLE "bank_booking_rule_accounts" ADD CONSTRAINT "bank_booking_rule_accounts_rule_id_bank_booking_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."bank_booking_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_booking_rule_accounts" ADD CONSTRAINT "bank_booking_rule_accounts_bank_account_id_bank_accounts_id_fk" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_booking_rules" ADD CONSTRAINT "bank_booking_rules_own_account_id_own_accounts_id_fk" FOREIGN KEY ("own_account_id") REFERENCES "public"."own_accounts"("id") ON DELETE restrict ON UPDATE no action;