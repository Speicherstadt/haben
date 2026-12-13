CREATE TABLE "elster_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"operation" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"result" jsonb,
	"message" text,
	"acknowledged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "elster_jobs_running" ON "elster_jobs" USING btree ("key") WHERE "elster_jobs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "elster_jobs_key" ON "elster_jobs" USING btree ("key");