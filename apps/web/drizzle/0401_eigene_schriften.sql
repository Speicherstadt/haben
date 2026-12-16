CREATE TABLE "custom_fonts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family" text NOT NULL,
	"style" text NOT NULL,
	"filename" text NOT NULL,
	"font" "bytea" NOT NULL,
	"sha256" text NOT NULL,
	"embedding_restricted" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "custom_fonts_sha256" ON "custom_fonts" USING btree ("sha256");