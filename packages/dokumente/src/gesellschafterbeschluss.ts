import { join } from "node:path";
import { formatEuro, type Gesellschafterbeschluss } from "@haben/core";
import { formatDate } from "./format.ts";
import { compileWith, getCompiler, PACKAGE_DIR } from "./typst-compiler.ts";

/** Feste Dokumentdaten; Nutzereingaben bleiben Text, niemals Typst-Quellcode. Keine automatisch erteilte Entlastung. */
export function gesellschafterbeschlussPdfData(d: Gesellschafterbeschluss) {
  const ergebnis = d.jahresergebnis < 0 ? "Jahresfehlbetrag" : "Jahresüberschuss";
  return {
    title: `Beschluss des Alleingesellschafters ${d.year}`,
    firma: d.firma.name,
    register: `Sitz: ${d.firma.sitz} · ${d.firma.registergericht}, ${d.firma.registernummer}`,
    einleitung: `${d.gesellschafter} hält sämtliche Geschäftsanteile der Gesellschaft und fasst folgenden Beschluss:`,
    feststellung: `Der Jahresabschluss zum 31.12.${d.year} in der Fassung „${d.fassungBezeichnung}“ vom ${formatDate(d.fassungDatum)} wird festgestellt. Die Bilanzsumme beträgt ${formatEuro(d.bilanzsumme)}. Der ${ergebnis} beträgt ${formatEuro(Math.abs(d.jahresergebnis))}.`,
    vortrag: `Der bisherige Gewinn-/Verlustvortrag beträgt ${formatEuro(d.ergebnisvortrag)}, das Jahresergebnis ${formatEuro(d.jahresergebnis)}.`,
    verwendung:
      d.neuerVortrag < 0
        ? `Der verbleibende Verlust von ${formatEuro(-d.neuerVortrag)} wird auf neue Rechnung vorgetragen.`
        : d.neuerVortrag > 0
          ? `Der verbleibende Gewinn von ${formatEuro(d.neuerVortrag)} wird auf neue Rechnung vorgetragen. Eine Ausschüttung wird nicht beschlossen.`
          : "Nach Verrechnung beträgt der Ergebnisvortrag 0,00 €. Eine Ausschüttung wird nicht beschlossen.",
    ortDatum: `${d.ort}, den ${formatDate(d.datum)}`,
    name: d.gesellschafter,
    referenz: `Abschlussbezug Haben ${d.year}: ${d.abschlussZahlenPruefwert ?? d.abschlussPruefwert}`,
  };
}
export function buildGesellschafterbeschlussPdf(d: Gesellschafterbeschluss): Uint8Array {
  return compileWith(
    getCompiler(),
    join(PACKAGE_DIR, "templates", "gesellschafterbeschluss.typ"),
    gesellschafterbeschlussPdfData(d),
    d.datum,
    "Das Gesellschafterprotokoll",
  );
}
