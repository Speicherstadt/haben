CREATE TABLE "order_confirmations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"number_year" smallint NOT NULL,
	"number_counter" integer NOT NULL,
	"issue_date" date NOT NULL,
	"contact_id" uuid,
	"quote_id" uuid,
	"external_source" text,
	"external_id" text,
	"document" jsonb NOT NULL,
	"pdf" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_confirmations_number_unique" UNIQUE("number"),
	CONSTRAINT "order_confirmations_external_ref_pair" CHECK (("order_confirmations"."external_source" is null) = ("order_confirmations"."external_id" is null)),
	CONSTRAINT "order_confirmations_number_year" CHECK ("order_confirmations"."number_year" = extract(year from "order_confirmations"."issue_date") and "order_confirmations"."number_counter" > 0)
);
--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "order_confirmations_number_counter" ON "order_confirmations" USING btree ("number_year","number_counter");--> statement-breakpoint
CREATE UNIQUE INDEX "order_confirmations_external_ref" ON "order_confirmations" USING btree ("external_source","external_id");