CREATE TABLE "mail_bounce_state" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"mailbox" text NOT NULL,
	"uid_validity" bigint,
	"last_uid" bigint DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone,
	"last_error" text,
	CONSTRAINT "mail_bounce_state_single_row" CHECK ("mail_bounce_state"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "mail_bounces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mail_log_id" uuid NOT NULL,
	"recipient" text NOT NULL,
	"reported_at" timestamp with time zone NOT NULL,
	"dismissed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_bounces_recipient" UNIQUE("mail_log_id","recipient")
);
--> statement-breakpoint
ALTER TABLE "mail_log" ADD COLUMN "message_id" text;--> statement-breakpoint
ALTER TABLE "mail_settings" ADD COLUMN "bounce_check" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "mail_bounces" ADD CONSTRAINT "mail_bounces_mail_log_id_mail_log_id_fk" FOREIGN KEY ("mail_log_id") REFERENCES "public"."mail_log"("id") ON DELETE no action ON UPDATE no action;