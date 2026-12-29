CREATE TABLE "loan_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"loan_id" uuid NOT NULL,
	"label" text NOT NULL,
	"date" date NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loan_files_label" CHECK (length(btrim("loan_files"."label")) > 0)
);
--> statement-breakpoint
ALTER TABLE "loan_files" ADD CONSTRAINT "loan_files_loan_id_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loan_files_loan_sha256" ON "loan_files" USING btree ("loan_id","sha256");--> statement-breakpoint
CREATE INDEX "loan_files_sha256" ON "loan_files" USING btree ("sha256");