CREATE TABLE "vat_extension_dismissals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"frequency" text NOT NULL,
	"dismissed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vat_extension_dismissals_frequency_unique" UNIQUE("frequency")
);
