import { ohneSteuerzeichen } from "@haben/core";
import { lockFileUse } from "./db/file-in-use.ts";
import type { Tx } from "./db/index.ts";
import { MAX_DOCUMENT_SIZE, type FileProblem } from "./grenzen.ts";
import { sha256Of, sniff, storeFile } from "./storage.ts";

/*
 * PDF als Anhang prüfen und ablegen, für Rechnungen und Angebote (rechnungen/attachment-store.ts) und für die
 * unterschriebenen SEPA-Mandate (stammdaten/sepa-mandate.ts). Liegt in der Infrastruktur, weil stammdaten unter
 * rechnungen steht.
 */

export type AttachmentFile = { bytes: Uint8Array; filename: string };

/** Was gegen die Datei als Anhang spricht, mit der Art, damit die REST-API den passenden Status wählt; sonst null */
export function attachmentFileIssue(file: AttachmentFile): FileProblem | null {
  if (file.bytes.byteLength === 0) return { kind: "leer", message: `${file.filename}: Die Datei ist leer.` };
  if (file.bytes.byteLength > MAX_DOCUMENT_SIZE) return { kind: "zu_gross", message: `${file.filename}: größer als 20 MB.` };
  if (sniff(file.bytes)?.kind !== "pdf") return { kind: "format", message: `${file.filename}: Als Anhang sind nur PDF-Dateien erlaubt.` };
  return null;
}

/** Was gegen die Datei als Anhang spricht, oder null; Typ am Inhalt erkannt, Grenze wie bei Belegen */
export function attachmentFileProblem(file: AttachmentFile): string | null {
  return attachmentFileIssue(file)?.message ?? null;
}

/** Dateiname ohne Pfad und Steuerzeichen, wie er in der E-Mail und im Archiv erscheint */
export function attachmentFilename(raw: string): string {
  const name = ohneSteuerzeichen(raw.split(/[\\/]/).pop() ?? "")
    .trim()
    .slice(0, 200);
  if (!name) return "Anhang.pdf";
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

/** Legt die geprüfte Datei unter der Sperre auf ihren Hash ab (siehe add in rechnungen/attachment-store.ts); liefert, was eine neue Zeile braucht */
export async function storeAttachmentFile(tx: Tx, file: AttachmentFile): Promise<{ filename: string; sha256: string; size: number }> {
  const sha256 = sha256Of(file.bytes);
  await lockFileUse(tx, sha256);
  await storeFile(file.bytes);
  return { filename: attachmentFilename(file.filename), sha256, size: file.bytes.byteLength };
}
