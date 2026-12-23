ALTER TABLE "bank_accounts" DROP CONSTRAINT "bank_accounts_auto_allocation";--> statement-breakpoint
ALTER TABLE "bank_accounts" DROP CONSTRAINT "bank_accounts_purpose";--> statement-breakpoint
ALTER TABLE "bank_accounts" DROP CONSTRAINT "bank_accounts_provider";--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD COLUMN "card_clearing_account" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD COLUMN "card_last4" text;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_card_clearing" ON "bank_accounts" USING btree ("card_clearing_account") WHERE "bank_accounts"."card_clearing_account";--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_card_last4" CHECK ("bank_accounts"."card_last4" is null or ("bank_accounts"."purpose" = 'kreditkarte' and "bank_accounts"."card_last4" ~ '^[0-9]{4}$'));--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_auto_allocation" CHECK (not "bank_accounts"."auto_allocation_enabled" or "bank_accounts"."purpose" not in ('privat', 'kreditkarte'));--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_purpose" CHECK ("bank_accounts"."purpose" in ('geschaeft', 'steuer', 'ruecklage', 'privat', 'kreditkarte', 'zahlungsdienstleister'));--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_provider" CHECK (("bank_accounts"."purpose" = 'zahlungsdienstleister' and "bank_accounts"."provider" is not null and "bank_accounts"."iban" is null and not "bank_accounts"."card_clearing_account"
        and (("bank_accounts"."ledger_index" between 1 and 9 and "bank_accounts"."bank_ledger_index" is null) or ("bank_accounts"."ledger_index" is null and "bank_accounts"."bank_ledger_index" is not null)))
      or ("bank_accounts"."purpose" = 'kreditkarte' and "bank_accounts"."provider" is null and "bank_accounts"."bank_ledger_index" is null
        and (("bank_accounts"."card_clearing_account" and "bank_accounts"."ledger_index" is null) or (not "bank_accounts"."card_clearing_account" and "bank_accounts"."ledger_index" is not null and "bank_accounts"."ledger_index" between 1 and 9)))
      or ("bank_accounts"."purpose" not in ('zahlungsdienstleister', 'kreditkarte') and "bank_accounts"."provider" is null and "bank_accounts"."ledger_index" is null and "bank_accounts"."iban" is not null
        and not "bank_accounts"."card_clearing_account"));