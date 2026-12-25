CREATE TABLE "installment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"agreed_on" date NOT NULL,
	"installments" jsonb NOT NULL,
	"called_on" date,
	CONSTRAINT "installment_plans_invoice_id_unique" UNIQUE("invoice_id"),
	CONSTRAINT "installment_plans_installments" CHECK (jsonb_array_length("installment_plans"."installments") >= 2)
);
--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;