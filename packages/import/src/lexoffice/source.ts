import type { LexofficeClient } from "./client.ts";

/**
 * Woher der Umzug liest: die Public API (LexofficeClient) oder eine Sicherung aus der Web-Oberfläche
 * (webExportSource). Beide liefern die Antworten in der Form der Public API.
 */
export type LexofficeSource = Pick<
  LexofficeClient,
  | "contacts"
  | "articles"
  | "postingCategories"
  | "voucherList"
  | "salesDocument"
  | "salesDocumentPdf"
  | "salesDocumentXml"
  | "orderDocument"
  | "orderDocumentPdf"
  | "voucher"
  | "file"
  | "filePreview"
  | "payments"
> &
  /** Fehlen bei der Sicherung aus der Web-Oberfläche: Ob und wie sie dort zu lesen sind, ist nicht belegt */
  Partial<Pick<LexofficeClient, "recurringTemplates" | "recurringTemplate">> &
  /** Nur die Public API: Die Sicherung führt PDF und XML eines Belegs als eigene Dateien */
  Partial<Pick<LexofficeClient, "fileXml">> & {
    /** Von wann die Angaben zum Beleg sind (ISO-Zeitpunkt), bei einer Sicherung ihr Beginn; die API antwortet mit dem Stand von jetzt */
    standVom?(id: string): string;
  };
