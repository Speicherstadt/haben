CREATE TABLE "gbr_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"version" smallint NOT NULL,
	"partner_number" integer NOT NULL,
	"previous_partner_number" integer,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gbr_assignments_version" CHECK ("gbr_assignments"."version" >= 1),
	CONSTRAINT "gbr_assignments_changed" CHECK ("gbr_assignments"."previous_partner_number" is distinct from "gbr_assignments"."partner_number")
);
--> statement-breakpoint
CREATE TABLE "gbr_capital_openings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" smallint NOT NULL,
	"partner_number" integer NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "gbr_capital_openings_year" CHECK ("gbr_capital_openings"."year" between 2000 and 2100),
	CONSTRAINT "gbr_capital_openings_amount" CHECK ("gbr_capital_openings"."amount" between -100000000000 and 100000000000)
);
--> statement-breakpoint
ALTER TABLE "gbr_assignments" ADD CONSTRAINT "gbr_assignments_journal_entry_id_journal_entries_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbr_assignments" ADD CONSTRAINT "gbr_assignments_partner_number_gbr_partners_id_fk" FOREIGN KEY ("partner_number") REFERENCES "public"."gbr_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbr_assignments" ADD CONSTRAINT "gbr_assignments_previous_partner_number_gbr_partners_id_fk" FOREIGN KEY ("previous_partner_number") REFERENCES "public"."gbr_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbr_capital_openings" ADD CONSTRAINT "gbr_capital_openings_partner_number_gbr_partners_id_fk" FOREIGN KEY ("partner_number") REFERENCES "public"."gbr_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gbr_assignments_entry_version" ON "gbr_assignments" USING btree ("journal_entry_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "gbr_capital_openings_year_partner" ON "gbr_capital_openings" USING btree ("year","partner_number");