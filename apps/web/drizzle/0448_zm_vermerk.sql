CREATE TABLE "zm_filings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" smallint NOT NULL,
	"month" smallint NOT NULL,
	"filed_on" date NOT NULL,
	"kennung" text NOT NULL,
	"zeilen" jsonb NOT NULL,
	"filename" text NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "zm_filings_month" CHECK ("zm_filings"."month" between 41 and 44)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "zm_filings_period" ON "zm_filings" USING btree ("year","month");--> statement-breakpoint
CREATE UNIQUE INDEX "zm_filings_kennung" ON "zm_filings" USING btree ("kennung");--> statement-breakpoint
CREATE INDEX "zm_filings_sha256" ON "zm_filings" USING btree ("sha256");