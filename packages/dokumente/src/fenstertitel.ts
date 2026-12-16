/*
 * Fenstertitel (#2497): Ein PDF mit Dokumenttitel bittet das PDF-Programm, den Titel statt des Dateinamens zu zeigen
 * (Katalog, /ViewerPreferences /DisplayDocTitle, ISO 32000-1, 12.2; verlangt von PDF/UA-1, ISO 14289-1, 7.1).
 * Typst schreibt den Eintrag nur beim Export als PDF/UA-1, Haben braucht aber PDF/A-3b (ZUGFeRD), und die Bindung nimmt
 * genau einen Standard. Deshalb kommt er hier dazu, wie Typst ihn bei PDF/UA-1 schreibt.
 *
 * Synchron und ohne PDF-Bibliothek, weil compileWith synchron ist: Typst schreibt den Katalog und das Info-Verzeichnis
 * unkomprimiert und eine klassische Querverweistabelle. Die Zeile kommt in den Katalog; was danach steht, rückt um
 * ihre Länge nach hinten, also wachsen die Einträge der Tabelle hinter der Einfügestelle und startxref um so viel. Alles
 * andere (Info, XMP, Zeitstempel, ID) bleibt Byte für Byte, dieselben Eingaben ergeben also weiter dasselbe PDF.
 */

const EINTRAG = "\n    /DisplayDocTitle true";

/** Das PDF aus Typst mit /DisplayDocTitle true, wenn es einen Dokumenttitel hat; sonst unverändert */
export function withDisplayDocTitle(pdf: Uint8Array): Uint8Array {
  const text = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength).toString("latin1");
  const xref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1] ?? Number.NaN);
  const trailerAt = text.indexOf("trailer", xref);
  if (!text.startsWith("xref", xref) || trailerAt < 0) return fehler("keine Querverweistabelle am Ende");
  const trailer = text.slice(trailerAt, text.indexOf("startxref", trailerAt));
  if (/\/(Prev|XRefStm)\b/.test(trailer)) return fehler("mehrere Querverweistabellen");
  const offsets = objectOffsets(text.slice(xref, trailerAt));

  const info = objekt(text, offsets, trailer, "Info") ?? fehler("kein Info-Verzeichnis");
  if (!/\/Title\s*[(<]/.test(info.text)) return pdf;
  const katalog = objekt(text, offsets, trailer, "Root") ?? fehler("kein Katalog");
  if (katalog.text.includes("/DisplayDocTitle")) return pdf;
  const vorgaben = /\/ViewerPreferences\s*<</.exec(katalog.text);
  if (!vorgaben) return fehler("keine ViewerPreferences im Katalog");

  const stelle = katalog.start + vorgaben.index + vorgaben[0].length;
  const tabelle = text
    .slice(xref)
    .replace(/^(\d{10})( \d{5} n)/gm, (zeile, offset: string, rest: string) =>
      Number(offset) > stelle ? `${String(Number(offset) + EINTRAG.length).padStart(10, "0")}${rest}` : zeile,
    )
    .replace(/startxref\s+\d+/, `startxref\n${xref + EINTRAG.length}`);
  return new Uint8Array(Buffer.from(text.slice(0, stelle) + EINTRAG + text.slice(stelle, xref) + tabelle, "latin1"));
}

/** Byte-Offset je Objektnummer aus den Abschnitten der Tabelle („erste Nummer, Anzahl“, dann je 20 Byte) */
function objectOffsets(tabelle: string): Map<number, number> {
  const offsets = new Map<number, number>();
  for (const abschnitt of tabelle.matchAll(/(\d+) (\d+)\r?\n((?:\d{10} \d{5} [nf]\s*\r?\n?)*)/g)) {
    const eintraege = [...(abschnitt[3] ?? "").matchAll(/(\d{10}) \d{5} ([nf])/g)];
    eintraege.forEach(([, offset, art], i) => {
      if (art === "n") offsets.set(Number(abschnitt[1]) + i, Number(offset));
    });
  }
  return offsets;
}

/** Das Objekt, auf das der Eintrag key des Trailers zeigt, bis vor endobj */
function objekt(text: string, offsets: Map<number, number>, trailer: string, key: "Info" | "Root"): { start: number; text: string } | undefined {
  const nummer = new RegExp(`/${key}\\s+(\\d+)\\s+0\\s+R`).exec(trailer)?.[1];
  const start = nummer === undefined ? undefined : offsets.get(Number(nummer));
  if (start === undefined || !text.startsWith(`${nummer} 0 obj`, start)) return undefined;
  return { start, text: text.slice(start, text.indexOf("endobj", start)) };
}

function fehler(grund: string): never {
  throw new Error(`Fenstertitel im PDF aus Typst nicht gesetzt: ${grund}. Hat sich die Ausgabe von Typst geändert?`);
}
