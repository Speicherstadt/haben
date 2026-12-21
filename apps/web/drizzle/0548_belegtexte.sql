ALTER TABLE "company" ADD COLUMN "belegtexte" jsonb DEFAULT '{}'::jsonb NOT NULL;
UPDATE "company"
SET "belegtexte" = jsonb_strip_nulls(jsonb_build_object(
  'rechnung.zahlung.ueberweisung', CASE WHEN "zahlungssatz" <> '' THEN jsonb_build_object('de', "zahlungssatz") END,
  'angebot.schlusssatz', CASE WHEN "schlusssatz_angebot" <> '' THEN jsonb_build_object('de', "schlusssatz_angebot") END
));
