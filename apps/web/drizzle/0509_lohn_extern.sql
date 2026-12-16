CREATE TABLE "external_payslip_cancellations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_payslip_id" uuid NOT NULL,
	"date" date NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_payslip_cancellations_external_payslip_id_unique" UNIQUE("external_payslip_id")
);
--> statement-breakpoint
CREATE TABLE "external_payslips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"month" smallint NOT NULL,
	"bezug" text NOT NULL,
	"art" text NOT NULL,
	"einzugsstelle" jsonb,
	"brutto" bigint NOT NULL,
	"lohnsteuer" bigint NOT NULL,
	"soli" bigint NOT NULL,
	"kirchensteuer" bigint NOT NULL,
	"sv_arbeitnehmer" bigint NOT NULL,
	"sv_arbeitgeber" bigint NOT NULL,
	"pauschsteuer" bigint NOT NULL,
	"auszahlung" bigint NOT NULL,
	"sha256" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"notiz" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_payslips_month_range" CHECK ("external_payslips"."month" between 1 and 12),
	CONSTRAINT "external_payslips_bezug" CHECK ("external_payslips"."bezug" in ('laufend', 'sonstig')),
	CONSTRAINT "external_payslips_art" CHECK ("external_payslips"."art" in ('ggf', 'minijob', 'beschaeftigt', 'extern')),
	CONSTRAINT "external_payslips_betraege" CHECK ("external_payslips"."brutto" > 0 and "external_payslips"."lohnsteuer" >= 0 and "external_payslips"."soli" >= 0 and "external_payslips"."kirchensteuer" >= 0 and "external_payslips"."sv_arbeitnehmer" >= 0 and "external_payslips"."sv_arbeitgeber" >= "external_payslips"."pauschsteuer" and "external_payslips"."pauschsteuer" >= 0 and "external_payslips"."auszahlung" >= 0)
);
--> statement-breakpoint
ALTER TABLE "external_payslip_cancellations" ADD CONSTRAINT "external_payslip_cancellations_external_payslip_id_external_payslips_id_fk" FOREIGN KEY ("external_payslip_id") REFERENCES "public"."external_payslips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_payslips" ADD CONSTRAINT "external_payslips_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "external_payslips_employee_month" ON "external_payslips" USING btree ("employee_id","year","month");