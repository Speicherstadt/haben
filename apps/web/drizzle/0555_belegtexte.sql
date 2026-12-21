ALTER TABLE "company" ADD COLUMN "belegtexte" jsonb DEFAULT '{}'::jsonb NOT NULL;
SELECT set_config('haben.actor', 'system:migration', true);
UPDATE "company"
SET "belegtexte" = jsonb_strip_nulls(jsonb_build_object(
  'rechnung.zahlung.ueberweisung', CASE WHEN "zahlungssatz" <> '' THEN jsonb_build_object('de', "zahlungssatz") END,
  'angebot.schlusssatz', CASE WHEN "schlusssatz_angebot" <> '' THEN jsonb_build_object('de', "schlusssatz_angebot") END
))
WHERE "zahlungssatz" <> '' OR "schlusssatz_angebot" <> '';
