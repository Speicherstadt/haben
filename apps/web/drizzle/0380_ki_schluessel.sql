CREATE TABLE "extraction_key" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extraction_key_single_row" CHECK ("extraction_key"."id" = 1)
);
