import { generatedPdf, invoiceXml } from "../../erzeugtes-pdf.ts";

/**
 * PDF eines erzeugten Dokuments für das Jahresarchiv: aus der Spalte, sonst aus dem Dokumentenspeicher (#2835). Ist die
 * Datei dort nicht lesbar (fehlt oder verändert), entsteht das Archiv ohne sie und FEHLER.txt nennt das Dokument mit
 * `label` („Rechnung RE-2026-001“), wie bei Belegen und Anhängen; null auch für eine Zeile ohne PDF.
 */
export async function archivePdf(
  row: { pdf: Uint8Array | null; sha256: string | null } | undefined,
  label: string,
  problems: string[],
): Promise<Buffer | null> {
  if (!row) return null;
  try {
    return await generatedPdf(row.pdf, row.sha256);
  } catch (error) {
    problems.push(`${label}: PDF nicht lesbar – ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Das XML einer Rechnung; eine fehlende oder beschädigte Originaldatei hält den Export nicht auf. Ohne Original ohne xmlBytes:
 * Die Datei muss zum SHA-256 in der rechnungen.csv passen, das Original steckt im PDF daneben
 */
export async function archiveXml(
  row: { xml: string | null; xmlFileSha256: string | null } | undefined,
  label: string,
  problems: string[],
): Promise<Buffer | null> {
  if (!row) return null;
  try {
    if (row.xmlFileSha256) return await invoiceXml(row);
    return row.xml ? Buffer.from(row.xml) : null;
  } catch (error) {
    problems.push(`${label}: XML nicht lesbar – ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
