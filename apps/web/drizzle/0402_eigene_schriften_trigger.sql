-- Eigene Schriften (#1376). Die Datei ist Binärdatei wie Logo und Briefpapier: Im Protokoll steht nur, dass und wann eine
-- Schrift kam oder ging, mit Familie, Schnitt, Dateiname und SHA-256.
CREATE OR REPLACE FUNCTION haben_audit_omitted_columns() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['ciphertext', 'pin_ciphertext', 'protocol_pdf', 'pdf', 'xml', 'logo', 'background', 'request_xml',
               'response_xml', 'server_response_xml', 'abholung', 'backup_codes_ciphertext', 'font']
$$;
--> statement-breakpoint
CREATE TRIGGER custom_fonts_audit AFTER INSERT OR UPDATE OR DELETE ON custom_fonts
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER custom_fonts_no_truncate BEFORE TRUNCATE ON custom_fonts
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
