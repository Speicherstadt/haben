-- #2562: Amazon-Abrechnungen automatisch prüfen. Der Zeitplan liegt wie bei psp_connections/etsy_connections an der
-- Verbindung: Intervall, volle Stunde in deutscher Zeit, aktiv und der Stand der letzten Prüfung. Die Vorgabe ist aus.
ALTER TABLE "amazon_sp_connections" ADD COLUMN "pruef_intervall" text DEFAULT 'taeglich' NOT NULL;--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD COLUMN "pruef_stunde" integer DEFAULT 6 NOT NULL;--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD COLUMN "aktiv" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD COLUMN "last_check_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD COLUMN "unvollstaendig" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD COLUMN "zeitplan_updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD CONSTRAINT "amazon_sp_connections_intervall" CHECK ("amazon_sp_connections"."pruef_intervall" in ('taeglich', 'woechentlich', 'vierzehntaegig'));--> statement-breakpoint
ALTER TABLE "amazon_sp_connections" ADD CONSTRAINT "amazon_sp_connections_stunde" CHECK ("amazon_sp_connections"."pruef_stunde" between 0 and 23);