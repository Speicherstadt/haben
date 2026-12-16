-- Authenticator und Wiederherstellungscodes bleiben wie andere Zugangsdaten aus dem Änderungsprotokoll heraus.
-- Die vorhandenen Ausschlüsse bleiben unverändert; die neue Spalte existiert nur in der neuen Tabelle.
CREATE OR REPLACE FUNCTION haben_audit_omitted_columns() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['ciphertext', 'pin_ciphertext', 'protocol_pdf', 'pdf', 'xml', 'logo', 'background', 'request_xml',
               'response_xml', 'server_response_xml', 'abholung', 'backup_codes_ciphertext']
$$;
--> statement-breakpoint
CREATE TRIGGER two_factor_audit AFTER INSERT OR UPDATE OR DELETE ON two_factor
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER two_factor_no_truncate BEFORE TRUNCATE ON two_factor
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
