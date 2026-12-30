import { readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { readEInvoiceXml } from "@speicherstadt/einvoice/read-pdf";
import { type ERechnungAnsicht, eRechnungAnsicht } from "./e-rechnung-ansicht.ts";
import { verschlankt } from "./e-rechnung-kompakt.ts";

/*
 * Darstellung einer E-Rechnung aus den Bytes ihrer Datei (#3902): für Belege, das Übernehmen, übernommene Rechnungen und
 * das Archiv. Wer die Datei sehen darf, prüft der Aufrufer.
 */

export type ERechnungDarstellung =
  | { art: "ansicht"; ansicht: ERechnungAnsicht }
  /** keine: Die Datei trägt keine E-Rechnung; unlesbar: ihr XML lässt sich nicht lesen; zu_gross: zu viele Elemente */
  | { art: "keine" | "unlesbar" | "zu_gross" };

/**
 * Die Datei, oder ihr schon dekodiertes XML (so speichert es eine übernommene Rechnung): Dessen Angabe zur Kodierung gilt
 * nur für die Bytes des Originals, ein zweites Dekodieren danach verdrehte die Umlaute
 */
export type ERechnungDatei = { bytes: Uint8Array; mimeType: string; filename: string } | { xml: string };

/** Mehr Markierungen liest die Ansicht nicht: Millionen Elemente belegten im Leser Gigabytes */
const MAX_MARKIERUNGEN = 500_000;

// split hört nach der Grenze auf, mehr Teile entstehen nicht
const zuViele = (xml: string): boolean => xml.split("<", MAX_MARKIERUNGEN + 2).length > MAX_MARKIERUNGEN + 1;

async function lesen(datei: ERechnungDatei) {
  const eingebettet = "xml" in datei ? datei : await readEInvoiceXml(datei).catch(() => "unlesbar" as const);
  if (eingebettet === "unlesbar") return { art: "mimeType" in datei && datei.mimeType === "application/pdf" ? ("keine" as const) : eingebettet };
  if (!eingebettet) return { art: "keine" as const };
  if (zuViele(eingebettet.xml)) return { art: "zu_gross" as const };
  try {
    const dokument = readEInvoiceDocument(eingebettet.xml);
    // ZUGFeRD 1.0 hat keine Angaben nach EN 16931, seine Elementnamen läse niemand: Es bleibt beim PDF
    if (dokument.root.name === "CrossIndustryDocument") return { art: "keine" as const };
    return { art: "gelesen" as const, dokument };
  } catch (fehler) {
    // XML, das keine Rechnung ist (etwa ein Kontoauszug), ließ sich lesen und trägt nur keine E-Rechnung
    const fremd = fehler instanceof Error && fehler.message.startsWith("Unknown XML format");
    return { art: fremd ? ("keine" as const) : ("unlesbar" as const) };
  }
}

/** Die Darstellung, allein aus dem XML der Datei */
export async function eRechnungDarstellung(datei: ERechnungDatei): Promise<ERechnungDarstellung> {
  const gelesen = await lesen(datei);
  if (gelesen.art !== "gelesen") return gelesen;
  return { art: "ansicht", ansicht: verschlankt(eRechnungAnsicht(gelesen.dokument)) };
}

/** Die `nr`-te Datei, die in der E-Rechnung steckt (BG-24); null, wenn es sie nicht gibt */
export async function eRechnungAnhang(datei: ERechnungDatei, nr: number): Promise<{ bytes: Uint8Array; filename: string } | null> {
  const gelesen = await lesen(datei);
  const anhang = gelesen.art === "gelesen" ? gelesen.dokument.attachments[nr] : undefined;
  if (!anhang?.content) return null;
  return { bytes: anhang.content, filename: anhang.filename || anhang.id || `anhang-${nr + 1}` };
}
