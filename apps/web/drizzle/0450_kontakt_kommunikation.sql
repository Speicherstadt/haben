ALTER TABLE "contacts" ADD COLUMN "kommunikation" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "mail_log" ADD COLUMN "cc" text;
--> statement-breakpoint
-- Bestehende Adressen und Nummern werden Kontaktwege (#912): jede E-Mail-Adresse als Allgemein in alter Reihenfolge, die
-- Telefonnummer als Arbeit, danach die Telefonnummer. Kontakte ohne beides bleiben unberührt, also ohne neue Version.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
UPDATE "contacts" AS c SET "kommunikation" = (
  SELECT coalesce(jsonb_agg(e.eintrag ORDER BY e.ord), '[]'::jsonb)
  FROM (
    SELECT jsonb_build_object('art', 'email', 'zweck', 'allgemein', 'wert', btrim(a.wert)) AS eintrag, a.ord
    FROM regexp_split_to_table(c.email, '[,;]') WITH ORDINALITY AS a(wert, ord)
    WHERE btrim(a.wert) <> ''
    UNION ALL
    SELECT jsonb_build_object('art', 'telefon', 'zweck', 'arbeit', 'wert', regexp_replace(btrim(c.telefon), '\s+', ' ', 'g')), 1000000
    WHERE btrim(c.telefon) <> ''
  ) AS e
)
WHERE btrim(c.email) <> '' OR btrim(c.telefon) <> '';
