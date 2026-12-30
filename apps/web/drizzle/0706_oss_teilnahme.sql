ALTER TABLE "company" ADD COLUMN "oss_seit" date;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "oss_ohne_schwelle" boolean DEFAULT false NOT NULL;