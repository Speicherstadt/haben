-- Laufende Positionen im Angebot (#4218). Ohne Standardwerte, damit festgeschriebene Angebote bleiben, wie sie sind; neue
-- Siegel nehmen die neuen Spalten in Format 8 auf.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();
--> statement-breakpoint
ALTER TABLE "quote_lines" ADD COLUMN "recurring" boolean;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "recurrence" text;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "min_term_months" smallint;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "notice_period" text;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD COLUMN "quote_id" uuid;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_quote_id_unique" UNIQUE("quote_id");--> statement-breakpoint
ALTER TABLE "quote_lines" ADD CONSTRAINT "quote_lines_recurring_kind" CHECK ("quote_lines"."recurring" is not true or "quote_lines"."kind" is null);--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_recurrence" CHECK ("quotes"."recurrence" ~ '^P(?!(?:11998[89]|11999[0-9])M|9999Y)(?:[124]W|(?:[1-9][0-9]{0,4}|1[01][0-9]{4})M|[1-9][0-9]{0,3}Y)$');--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_min_term" CHECK ("quotes"."min_term_months" between 1 and 120);--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_notice_period" CHECK ("quotes"."notice_period" ~ '^P[1-9][0-9]?[WM]$');
--> statement-breakpoint
DO $$
DECLARE angebote jsonb := '{"art":"quotes","tabelle":"quotes","ohne":["decision","decided_at","invoice_id","updated_at"],"teile":[{"tabelle":"quote_lines","fk":"quote_id","reihenfolge":["id"]},{"tabelle":"quote_attachments","fk":"quote_id","reihenfolge":["id"]}]}';
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_quotes_8', angebote);
  PERFORM haben_seal_format('quotes', 'haben_doc_quotes_8', haben_seal_paths('quotes', angebote));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
