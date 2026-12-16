ALTER TABLE "allocations" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "articles" ALTER COLUMN "unit_price" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "asset_depreciations" ALTER COLUMN "depreciation" SET DATA TYPE bigint, ALTER COLUMN "disposal" SET DATA TYPE bigint, ALTER COLUMN "private_use" SET DATA TYPE bigint, ALTER COLUMN "private_use_vat" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "assets" ALTER COLUMN "cost" SET DATA TYPE bigint, ALTER COLUMN "opening_book_value" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "bank_imports" ALTER COLUMN "opening_balance" SET DATA TYPE bigint, ALTER COLUMN "closing_balance" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "bank_opening_balances" ALTER COLUMN "amount" SET DATA TYPE bigint, ALTER COLUMN "suggested" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "bank_transactions" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_entries" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "contacts" ALTER COLUMN "hourly_rate_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "datev_bookings" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "dividends" ALTER COLUMN "brutto" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "document_amounts" ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "document_settlements" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "document_splits" ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint, ALTER COLUMN "gross" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "dunnings" ALTER COLUMN "open" SET DATA TYPE bigint, ALTER COLUMN "fee" SET DATA TYPE bigint, ALTER COLUMN "flat_fee" SET DATA TYPE bigint, ALTER COLUMN "interest" SET DATA TYPE bigint, ALTER COLUMN "total" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "monatsgehalt" SET DATA TYPE bigint, ALTER COLUMN "pkv_basisbeitrag" SET DATA TYPE bigint, ALTER COLUMN "pkv_zuschuss" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "fastbill_receipts" ALTER COLUMN "gross" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "iab_abzuege" ALTER COLUMN "betrag" SET DATA TYPE bigint, ALTER COLUMN "kosten" SET DATA TYPE bigint, ALTER COLUMN "korrektur" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "iab_zuordnungen" ALTER COLUMN "hinzurechnung" SET DATA TYPE bigint, ALTER COLUMN "herabsetzung" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "import_conflicts" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "import_movements" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "invoice_lines" ALTER COLUMN "unit_price" SET DATA TYPE bigint, ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "discount_amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "invoice_settlements" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "invoice_taxes" ALTER COLUMN "base" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "discount_amount" SET DATA TYPE bigint, ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint, ALTER COLUMN "gross" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "journal_lines" ALTER COLUMN "debit" SET DATA TYPE bigint, ALTER COLUMN "credit" SET DATA TYPE bigint, ALTER COLUMN "basis" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "legacy_bank_transactions" ALTER COLUMN "amount" SET DATA TYPE bigint, ALTER COLUMN "fee" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "legacy_dunnings" ALTER COLUMN "total" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "legacy_order_documents" ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint, ALTER COLUMN "gross" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "legacy_vat_reports" ALTER COLUMN "kz83" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "legacy_voucher_payments" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "lexoffice_vouchers" ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint, ALTER COLUMN "gross" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "loans" ALTER COLUMN "opening_balance" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "pauschalen" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "payslips" ALTER COLUMN "brutto" SET DATA TYPE bigint, ALTER COLUMN "steuer_brutto" SET DATA TYPE bigint, ALTER COLUMN "sv_brutto" SET DATA TYPE bigint, ALTER COLUMN "pauschal_brutto" SET DATA TYPE bigint, ALTER COLUMN "lohnsteuer" SET DATA TYPE bigint, ALTER COLUMN "soli" SET DATA TYPE bigint, ALTER COLUMN "kirchensteuer" SET DATA TYPE bigint, ALTER COLUMN "sv_arbeitnehmer" SET DATA TYPE bigint, ALTER COLUMN "sv_arbeitgeber" SET DATA TYPE bigint, ALTER COLUMN "pauschsteuer" SET DATA TYPE bigint, ALTER COLUMN "netto" SET DATA TYPE bigint, ALTER COLUMN "auszahlung" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "quote_lines" ALTER COLUMN "unit_price" SET DATA TYPE bigint, ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "discount_amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "quotes" ALTER COLUMN "net" SET DATA TYPE bigint, ALTER COLUMN "tax" SET DATA TYPE bigint, ALTER COLUMN "gross" SET DATA TYPE bigint, ALTER COLUMN "discount_amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "sepa_direct_debit_items" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "sepa_transfer_items" ALTER COLUMN "amount" SET DATA TYPE bigint, ALTER COLUMN "skonto" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "service_entries" ALTER COLUMN "hourly_rate_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "sevdesk_check_account_balances" ALTER COLUMN "balance" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "vat_extension_submissions" ALTER COLUMN "kz38" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "vat_extensions" ALTER COLUMN "sondervorauszahlung" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "vat_return_filings" ALTER COLUMN "kz83" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "vat_returns" ALTER COLUMN "kz81" SET DATA TYPE bigint, ALTER COLUMN "kz86" SET DATA TYPE bigint, ALTER COLUMN "kz21" SET DATA TYPE bigint, ALTER COLUMN "kz45" SET DATA TYPE bigint, ALTER COLUMN "kz60" SET DATA TYPE bigint, ALTER COLUMN "kz48" SET DATA TYPE bigint, ALTER COLUMN "kz66" SET DATA TYPE bigint, ALTER COLUMN "kz46" SET DATA TYPE bigint, ALTER COLUMN "kz47" SET DATA TYPE bigint, ALTER COLUMN "kz84" SET DATA TYPE bigint, ALTER COLUMN "kz85" SET DATA TYPE bigint, ALTER COLUMN "kz67" SET DATA TYPE bigint, ALTER COLUMN "kz41" SET DATA TYPE bigint, ALTER COLUMN "kz43" SET DATA TYPE bigint, ALTER COLUMN "kz89" SET DATA TYPE bigint, ALTER COLUMN "kz93" SET DATA TYPE bigint, ALTER COLUMN "kz61" SET DATA TYPE bigint, ALTER COLUMN "kz62" SET DATA TYPE bigint, ALTER COLUMN "kz50" SET DATA TYPE bigint, ALTER COLUMN "kz39" SET DATA TYPE bigint, ALTER COLUMN "kz83" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "write_offs" ALTER COLUMN "amount" SET DATA TYPE bigint;