import { eRechnungAnhang, eRechnungDarstellung, type ERechnungDarstellung } from "../../e-rechnung-darstellung.ts";
import { loadFile } from "../../storage.ts";
import { legacyVoucherFile } from "./umzug-belege.ts";

/* Die E-Rechnung in der Datei eines Altbelegs (#3902), als XML oder in ein ZUGFeRD-PDF eingebettet */
async function datei(fileId: string) {
  const file = await legacyVoucherFile(fileId);
  if (!file || (file.mimeType !== "application/pdf" && file.mimeType !== "application/xml")) return null;
  return { bytes: await loadFile(file.sha256), mimeType: file.mimeType, filename: file.filename };
}

export async function archivERechnung(fileId: string): Promise<ERechnungDarstellung> {
  const original = await datei(fileId);
  return original ? eRechnungDarstellung(original) : { art: "keine" };
}

export async function archivERechnungAnhang(fileId: string, nr: number) {
  const original = await datei(fileId);
  return original && eRechnungAnhang(original, nr);
}
