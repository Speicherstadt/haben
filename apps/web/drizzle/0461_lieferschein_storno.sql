CREATE TABLE "delivery_note_cancellations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"delivery_note_id" uuid NOT NULL,
	"date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_note_cancellations_delivery_note_id_unique" UNIQUE("delivery_note_id")
);
--> statement-breakpoint
ALTER TABLE "delivery_note_drafts" ADD COLUMN "replaces_id" uuid;--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD COLUMN "replaces_id" uuid;--> statement-breakpoint
ALTER TABLE "delivery_note_cancellations" ADD CONSTRAINT "delivery_note_cancellations_delivery_note_id_delivery_notes_id_fk" FOREIGN KEY ("delivery_note_id") REFERENCES "public"."delivery_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_note_cancellations_date" ON "delivery_note_cancellations" USING btree ("date");--> statement-breakpoint
ALTER TABLE "delivery_note_drafts" ADD CONSTRAINT "delivery_note_drafts_replaces_id_delivery_notes_id_fk" FOREIGN KEY ("replaces_id") REFERENCES "public"."delivery_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD CONSTRAINT "delivery_notes_replaces_fk" FOREIGN KEY ("replaces_id") REFERENCES "public"."delivery_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_note_drafts_replaces" ON "delivery_note_drafts" USING btree ("replaces_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_notes_replaces" ON "delivery_notes" USING btree ("replaces_id");--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD CONSTRAINT "delivery_notes_replaces_self" CHECK ("delivery_notes"."replaces_id" is null or "delivery_notes"."replaces_id" <> "delivery_notes"."id");