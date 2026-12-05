CREATE TABLE "delivery_note_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_confirmation_id" uuid NOT NULL,
	"issue_date" date NOT NULL,
	"delivery_date" date NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"lines" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delivery_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"number_year" smallint NOT NULL,
	"number_counter" integer NOT NULL,
	"issue_date" date NOT NULL,
	"contact_id" uuid,
	"order_confirmation_id" uuid NOT NULL,
	"document" jsonb NOT NULL,
	"pdf" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_notes_number_unique" UNIQUE("number"),
	CONSTRAINT "delivery_notes_number_year" CHECK ("delivery_notes"."number_year" = extract(year from "delivery_notes"."issue_date") and "delivery_notes"."number_counter" > 0)
);
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "delivery_note_number_format" text DEFAULT 'LS-{JJJJ}-{NNN}' NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_note_drafts" ADD CONSTRAINT "delivery_note_drafts_order_confirmation_id_order_confirmations_id_fk" FOREIGN KEY ("order_confirmation_id") REFERENCES "public"."order_confirmations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD CONSTRAINT "delivery_notes_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD CONSTRAINT "delivery_notes_order_confirmation_id_order_confirmations_id_fk" FOREIGN KEY ("order_confirmation_id") REFERENCES "public"."order_confirmations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_note_drafts_order_confirmation" ON "delivery_note_drafts" USING btree ("order_confirmation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_notes_number_counter" ON "delivery_notes" USING btree ("number_year","number_counter");--> statement-breakpoint
CREATE INDEX "delivery_notes_order_confirmation" ON "delivery_notes" USING btree ("order_confirmation_id");--> statement-breakpoint
CREATE INDEX "delivery_notes_number_trgm_idx" ON "delivery_notes" USING gin (haben_unaccent("number") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "delivery_notes_customer_trgm_idx" ON "delivery_notes" USING gin (haben_unaccent("document" #>> '{buyer,name}') gin_trgm_ops);