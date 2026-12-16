ALTER TABLE "mail_log" ADD COLUMN "sent_folder" text;--> statement-breakpoint
ALTER TABLE "mail_log" ADD COLUMN "sent_folder_error" text;--> statement-breakpoint
ALTER TABLE "mail_settings" ADD COLUMN "sent_folder" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "mail_settings" ADD COLUMN "imap_host" text DEFAULT '' NOT NULL;