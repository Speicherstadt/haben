CREATE TABLE "legacy_payment_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"voucher_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"payment" jsonb NOT NULL,
	"payment_ids" text[] NOT NULL,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "legacy_payment_states" ADD CONSTRAINT "legacy_payment_states_voucher_id_lexoffice_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."lexoffice_vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legacy_payment_states" ADD CONSTRAINT "legacy_payment_states_import_id_lexoffice_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."lexoffice_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "legacy_payment_states_voucher_import" ON "legacy_payment_states" USING btree ("voucher_id","import_id");--> statement-breakpoint
CREATE INDEX "legacy_payment_states_voucher" ON "legacy_payment_states" USING btree ("voucher_id","created_at");