CREATE TABLE "cost_centers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dimension" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cost_centers_dimension" CHECK ("cost_centers"."dimension" in ('kost1', 'kost2')),
	CONSTRAINT "cost_centers_code" CHECK ("cost_centers"."code" ~ '^[A-Za-z0-9_][A-Za-z0-9_ ]{0,35}$' and "cost_centers"."code" = btrim("cost_centers"."code")),
	CONSTRAINT "cost_centers_name" CHECK (length(btrim("cost_centers"."name")) between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "kost1_id" uuid;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "kost2_id" uuid;--> statement-breakpoint
ALTER TABLE "document_splits" ADD COLUMN "kost1_id" uuid;--> statement-breakpoint
ALTER TABLE "document_splits" ADD COLUMN "kost2_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD COLUMN "kost1" text;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD COLUMN "kost2" text;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD COLUMN "euer_gruppierung" smallint;--> statement-breakpoint
CREATE UNIQUE INDEX "cost_centers_dimension_code_key" ON "cost_centers" USING btree ("dimension","code");--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_kost1_id_cost_centers_id_fk" FOREIGN KEY ("kost1_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_kost2_id_cost_centers_id_fk" FOREIGN KEY ("kost2_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_splits" ADD CONSTRAINT "document_splits_kost1_id_cost_centers_id_fk" FOREIGN KEY ("kost1_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_splits" ADD CONSTRAINT "document_splits_kost2_id_cost_centers_id_fk" FOREIGN KEY ("kost2_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;