CREATE TABLE "moco_connection" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"domain" text NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moco_connection_single_row" CHECK ("moco_connection"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "moco_id" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_moco_id_unique" UNIQUE("moco_id");