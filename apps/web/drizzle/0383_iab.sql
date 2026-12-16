CREATE TABLE "iab_abzuege" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"jahr" smallint NOT NULL,
	"betrag" integer NOT NULL,
	"art" text NOT NULL,
	"kosten" integer,
	"gewinn" bigint,
	"bestand_vollstaendig" boolean NOT NULL,
	"korrektur" integer DEFAULT 0 NOT NULL,
	"geprueft" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iab_abzuege_betrag" CHECK ("iab_abzuege"."betrag" between 1 and 20000000)
);
--> statement-breakpoint
CREATE TABLE "iab_zuordnungen" (
	"iab_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"hinzurechnung" integer NOT NULL,
	"herabsetzung" integer NOT NULL,
	"nutzung_bestaetigt" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iab_zuordnungen_iab_id_asset_id_pk" PRIMARY KEY("iab_id","asset_id"),
	CONSTRAINT "iab_zuordnungen_betrag" CHECK ("iab_zuordnungen"."hinzurechnung" > 0 and "iab_zuordnungen"."herabsetzung" between 0 and "iab_zuordnungen"."hinzurechnung")
);
--> statement-breakpoint
DROP INDEX "annual_submissions_sent";--> statement-breakpoint
ALTER TABLE "annual_submissions" ADD COLUMN "corrects_id" uuid;--> statement-breakpoint
ALTER TABLE "iab_zuordnungen" ADD CONSTRAINT "iab_zuordnungen_iab_id_iab_abzuege_id_fk" FOREIGN KEY ("iab_id") REFERENCES "public"."iab_abzuege"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iab_zuordnungen" ADD CONSTRAINT "iab_zuordnungen_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "iab_abzuege_jahr_idx" ON "iab_abzuege" USING btree ("jahr");--> statement-breakpoint
CREATE INDEX "iab_zuordnungen_asset_idx" ON "iab_zuordnungen" USING btree ("asset_id");--> statement-breakpoint
ALTER TABLE "annual_submissions" ADD CONSTRAINT "annual_submissions_corrects_fk" FOREIGN KEY ("corrects_id") REFERENCES "public"."annual_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "annual_submissions_correction" ON "annual_submissions" USING btree ("corrects_id") WHERE "annual_submissions"."kind" = 'send' and "annual_submissions"."ok" and "annual_submissions"."corrects_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "annual_submissions_sent" ON "annual_submissions" USING btree ("form","year") WHERE "annual_submissions"."kind" = 'send' and "annual_submissions"."ok" and "annual_submissions"."corrects_id" is null;
--> statement-breakpoint
CREATE TRIGGER iab_abzuege_audit AFTER INSERT OR UPDATE OR DELETE ON iab_abzuege
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER iab_abzuege_no_truncate BEFORE TRUNCATE ON iab_abzuege
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER iab_zuordnungen_audit AFTER INSERT OR UPDATE OR DELETE ON iab_zuordnungen
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER iab_zuordnungen_no_truncate BEFORE TRUNCATE ON iab_zuordnungen
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
