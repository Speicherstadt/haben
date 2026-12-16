CREATE TABLE "psp_oauth" (
	"id" text PRIMARY KEY NOT NULL,
	"actor" text NOT NULL,
	"provider" text NOT NULL,
	"phase" text NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
