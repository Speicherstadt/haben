import { sql } from "drizzle-orm";
import { invoices } from "./schema.ts";

/** SHA-256 der Originaldatei einer Rechnung: ihr PDF oder, bei einer Übernahme ohne PDF (#4203), die XML-Datei */
export const originalSha256 = sql<string | null>`coalesce(${invoices.pdfSha256}, ${invoices.xmlFileSha256})`;
