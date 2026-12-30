ALTER TABLE "contact_files" ADD COLUMN "audit_zufall" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "contact_notes" ADD COLUMN "audit_zufall" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "loan_files" ADD COLUMN "audit_zufall" uuid DEFAULT gen_random_uuid() NOT NULL;