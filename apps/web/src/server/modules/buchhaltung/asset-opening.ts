import { openingDateIssue } from "@haben/core";

/**
 * Der erste Tag in Haben einer Anlage ist ein Monatserster oder der Anschaffungstag (#2714). Gesperrt bleibt die
 * gespeicherte Angabe, sonst hielte eine alte Angabe das Speichern von Bezeichnung und Notiz auf. Leer = in Ordnung.
 */
export const assetOpeningIssue = (openingDate: string | null, acquisitionDate: string, editable = true) =>
  editable && openingDate ? openingDateIssue(openingDate, acquisitionDate) : null;
