CREATE TABLE "shareholder_resolution_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resolution_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shareholder_resolutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"filename" text NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shareholder_resolution_files" ADD CONSTRAINT "shareholder_resolution_files_resolution_id_shareholder_resolutions_id_fk" FOREIGN KEY ("resolution_id") REFERENCES "public"."shareholder_resolutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shareholder_resolutions" ADD CONSTRAINT "shareholder_resolutions_year_year_closings_year_fk" FOREIGN KEY ("year") REFERENCES "public"."year_closings"("year") ON DELETE no action ON UPDATE no action;