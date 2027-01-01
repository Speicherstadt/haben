ALTER TABLE "lexoffice_vouchers" DROP CONSTRAINT "lexoffice_vouchers_lexoffice_id_unique";--> statement-breakpoint
ALTER TABLE "lexoffice_vouchers" ADD COLUMN "replaces_id" uuid;--> statement-breakpoint
ALTER TABLE "lexoffice_vouchers" ADD CONSTRAINT "lexoffice_vouchers_replaces_id_lexoffice_vouchers_id_fk" FOREIGN KEY ("replaces_id") REFERENCES "public"."lexoffice_vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lexoffice_vouchers_replaces" ON "lexoffice_vouchers" USING btree ("replaces_id");--> statement-breakpoint
ALTER TABLE "lexoffice_vouchers" ADD CONSTRAINT "lexoffice_vouchers_lexoffice_id_replaces_id_unique" UNIQUE NULLS NOT DISTINCT("lexoffice_id","replaces_id");