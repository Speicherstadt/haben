import { gekuerzterDateiname, ohneSteuerzeichen } from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { MAX_DOCUMENT_SIZE, type FileProblem } from "../../grenzen.ts";
import { type DocumentKind, loadFile, sniff } from "../../storage.ts";

export { MAX_DOCUMENT_SIZE };

/** Passt der Inhalt nicht zu so einem Namen, hilft „Erlaubt sind PDF“ allein nicht weiter; XML kann heil sein und nur keine E-Rechnung */
const PDF_ODER_BILD = /\.(?:pdf|jpe?g|png|webp|hei[cf])$/i;

/** Was gegen die Datei als Beleg spricht, oder null; dieselben Regeln für Upload, E-Mail und REST-API */
export function documentFileProblem(file: { bytes: Uint8Array; filename: string }): FileProblem | null {
  if (file.bytes.byteLength === 0) return { kind: "leer", message: `${file.filename}: Die Datei ist leer.` };
  if (file.bytes.byteLength > MAX_DOCUMENT_SIZE) return { kind: "zu_gross", message: `${file.filename}: größer als 20 MB.` };
  const kaputt = PDF_ODER_BILD.test(file.filename) ? "Die Datei ist beschädigt oder kein echtes PDF oder Bild. " : "";
  if (!sniff(file.bytes)) return { kind: "format", message: `${file.filename}: ${kaputt}Erlaubt sind PDF, JPEG, PNG, WebP, HEIC und E-Rechnungs-XML.` };
  return null;
}

/** Endungen der Formate, die Haben annimmt; ein Datum wie „Rechnung 24.11.2026“ endet damit nicht auf einer. */
export const DATEIENDUNG = /\.(?:pdf|jpe?g|png|webp|hei[cf]|xml)$/i;

/**
 * Name, unter dem ein Beleg gespeichert wird: ohne Steuer- und Richtungszeichen, höchstens 200 Zeichen. Endet er nicht auf
 * ein Format, das Haben annimmt, kommt die Endung des erkannten Typs dazu: Wer eine Mail an das Postfach schickt, bestimmt
 * sonst, womit der Rechner die heruntergeladene Datei öffnet.
 */
export function belegDateiname(filename: string, kind: DocumentKind): string {
  const name = ohneSteuerzeichen(filename).trim();
  const vorhanden = DATEIENDUNG.exec(name)?.[0];
  const endung = vorhanden ?? (kind === "jpeg" ? ".jpg" : `.${kind}`);
  const stamm = vorhanden ? name.slice(0, -vorhanden.length) : name;
  return `${gekuerzterDateiname(stamm, 200 - endung.length) || "Beleg"}${endung}`;
}

/**
 * Datei eines Belegs, wie sie hochgeladen wurde; null, wenn es den Beleg nicht gibt. Fehlt sie im Speicher oder passt sie
 * nicht zu ihrem SHA-256, wirft es. Auch ein früher gespeicherter Name bekommt die Endung des Inhalts. Liest nur: getDocument gäbe eine unterbrochene Auslesung wieder frei.
 */
export async function loadDocumentFile(id: string): Promise<{ bytes: Uint8Array; filename: string; mimeType: string } | null> {
  const [doc] = await db
    .select({ sha256: schema.documents.sha256, filename: schema.documents.filename, mimeType: schema.documents.mimeType })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  if (!doc) return null;
  const bytes = await loadFile(doc.sha256);
  const kind = sniff(bytes)?.kind;
  return { bytes, filename: kind ? belegDateiname(doc.filename, kind) : doc.filename, mimeType: doc.mimeType };
}
