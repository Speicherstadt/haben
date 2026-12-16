ALTER TABLE "bank_accounts" DROP CONSTRAINT "bank_accounts_provider";--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD COLUMN "bank_ledger_index" smallint;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_bank_ledger_index_unique" UNIQUE("bank_ledger_index");--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_bank_ledger" CHECK ("bank_accounts"."bank_ledger_index" is null or ("bank_accounts"."bank_ledger_index" between 1 and 88 and "bank_accounts"."purpose" <> 'privat'));--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_provider" CHECK (("bank_accounts"."purpose" = 'zahlungsdienstleister' and "bank_accounts"."provider" is not null and "bank_accounts"."iban" is null
        and (("bank_accounts"."ledger_index" between 1 and 9 and "bank_accounts"."bank_ledger_index" is null) or ("bank_accounts"."ledger_index" is null and "bank_accounts"."bank_ledger_index" is not null)))
      or ("bank_accounts"."purpose" <> 'zahlungsdienstleister' and "bank_accounts"."provider" is null and "bank_accounts"."ledger_index" is null and "bank_accounts"."iban" is not null));