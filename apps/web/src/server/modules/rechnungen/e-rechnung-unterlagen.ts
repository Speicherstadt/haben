import type { SupportingDocument } from "@haben/dokumente";
import type { Tx } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";
import { listInvoiceAttachments } from "./attachments.ts";
import { eRechnungZuGross } from "./e-rechnung-groesse.ts";
import { InvoiceError } from "./invoice-error.ts";

/*
 * Anhänge in die E-Rechnung (#1279): Ist der Schalter am Entwurf an, kommen beim Festschreiben die Anhänge der Rechnung
 * samt Stundennachweis als rechnungsbegründende Unterlagen (BG-24) ins XML, vor dem Versiegeln. Aus bleibt das XML, wie
 * es ohne Anhänge wäre (Tristan in #1279, 03.12.2026).
 */

/**
 * Die Unterlagen in der Reihenfolge am Beleg, der Stundennachweis zuletzt; Kennung „Anlage 1“, „Anlage 2“ … (BT-122),
 * Beschreibung der Dateiname ohne Endung. Zwei Anhänge können gleich heißen; im XML muss der Dateiname eindeutig sein
 * (XRechnung BR-DE-22), dann bekommt der zweite „ (2)“ vor der Endung.
 */
export async function eRechnungUnterlagen(tx: Tx, invoiceId: string, nachweis: { filename: string; pdf: Uint8Array } | null): Promise<SupportingDocument[]> {
  const anhaenge = await listInvoiceAttachments(invoiceId, tx);
  // Schon die Anhänge allein zu groß: ablehnen, bevor bis zu zehn Dateien zu 20 MB in den Speicher kommen
  const base64 = Math.ceil((anhaenge.reduce((sum, a) => sum + a.size, 0) + (nachweis?.pdf.byteLength ?? 0)) / 3) * 4;
  const vorab = eRechnungZuGross(base64);
  if (vorab) throw new InvoiceError(vorab);
  const dateien: { filename: string; content: Uint8Array }[] = [];
  for (const anhang of anhaenge) dateien.push({ filename: anhang.filename, content: await loadFile(anhang.sha256) });
  if (nachweis) dateien.push({ filename: nachweis.filename, content: nachweis.pdf });
  const vergeben = new Set<string>();
  return dateien.map(({ filename, content }, i) => {
    const eindeutig = eindeutigerName(filename, vergeben);
    vergeben.add(eindeutig);
    return { id: `Anlage ${i + 1}`, description: filename.replace(/\.pdf$/i, ""), filename: eindeutig, mimeCode: "application/pdf", content };
  });
}

function eindeutigerName(filename: string, vergeben: ReadonlySet<string>): string {
  if (!vergeben.has(filename)) return filename;
  const punkt = filename.lastIndexOf(".");
  const [stamm, endung] = punkt > 0 ? [filename.slice(0, punkt), filename.slice(punkt)] : [filename, ""];
  for (let n = 2; ; n++) {
    const name = `${stamm} (${n})${endung}`;
    if (!vergeben.has(name)) return name;
  }
}
