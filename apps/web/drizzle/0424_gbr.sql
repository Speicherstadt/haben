CREATE TABLE "gbr_partners" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "gbr_partners_number" CHECK ("gbr_partners"."id" between 1 and 9999),
	CONSTRAINT "gbr_partners_name" CHECK (char_length(trim("gbr_partners"."name")) between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "gbr_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" smallint NOT NULL,
	"partner_number" integer NOT NULL,
	"weight" integer NOT NULL,
	CONSTRAINT "gbr_shares_year" CHECK ("gbr_shares"."year" between 2000 and 2100),
	CONSTRAINT "gbr_shares_weight" CHECK ("gbr_shares"."weight" between 0 and 1000000)
);
--> statement-breakpoint
ALTER TABLE "company" DROP CONSTRAINT "company_rechtsform";--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "gbr_partner_number" integer;--> statement-breakpoint
ALTER TABLE "gbr_shares" ADD CONSTRAINT "gbr_shares_partner_number_gbr_partners_id_fk" FOREIGN KEY ("partner_number") REFERENCES "public"."gbr_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gbr_shares_year_partner" ON "gbr_shares" USING btree ("year","partner_number");--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_gbr_partner_number_gbr_partners_id_fk" FOREIGN KEY ("gbr_partner_number") REFERENCES "public"."gbr_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company" ADD CONSTRAINT "company_rechtsform" CHECK ("company"."rechtsform" in ('einzelunternehmen', 'gbr', 'gmbh', 'ug'));