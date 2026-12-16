import { sql } from "drizzle-orm";
import { schema } from "../../db/index.ts";

/** Eine erfolgreiche Berichtigung ersetzt genau ihre Vorgängerin, unabhängig von Zeitstempeln. */
export const abgabeNichtErsetzt = sql<boolean>`not exists (
  select 1 from annual_submissions as berichtigung
  where berichtigung.corrects_id = ${schema.annualSubmissions.id} and berichtigung.kind = 'send' and berichtigung.ok
)`;
