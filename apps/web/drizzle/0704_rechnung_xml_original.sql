-- Übernommene Rechnung ohne PDF (#4203): der SHA-256 der XML-Datei, die als Original im Dokumentenspeicher liegt. Format 15
-- liest die Spalte, mit denselben Teilen wie Format 14 (0688). Festgeschriebene Rechnungen behalten NULL; ihre Siegel
-- bleiben in ihrem Format (docs/entwicklung.md, Versiegelte Tabellen ändern).
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "xml_file_sha256" text;
--> statement-breakpoint
DO $$
DECLARE
  spec jsonb := '{
    "tabelle": "invoices",
    "teile": [
      {"tabelle": "invoice_lines", "fk": "invoice_id", "reihenfolge": ["id"]},
      {"tabelle": "invoice_taxes", "fk": "invoice_id", "reihenfolge": ["rate"]},
      {"tabelle": "invoice_attachments", "fk": "invoice_id", "reihenfolge": ["id"]}
    ]
  }';
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_invoices_15', spec);
  PERFORM haben_seal_format('invoices', 'haben_doc_invoices_15', haben_seal_paths('invoices', spec));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
