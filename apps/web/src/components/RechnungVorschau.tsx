import { getRechnungERechnung } from "../server/functions/e-rechnung.ts";
import { ERechnungVorschau } from "./ERechnungVorschau.tsx";
import { PdfVorschau } from "./PdfVorschau.tsx";

const ladeERechnung = (id: string) => getRechnungERechnung({ data: id });

/**
 * Gespeichertes PDF einer Rechnung; bei einer aus einem Fremdsystem übernommenen E-Rechnung (`fremd`) ihre Darstellung aus
 * dem XML, umschaltbar auf das PDF (#3902). Ohne Angabe zu `fremd` entscheidet erst die Antwort.
 * `karte` auf der Seite der Rechnung, wo die Darstellung sonst frei in der Spalte
 * stünde.
 */
export function RechnungVorschau({ id, title, fremd, karte }: { id: string; title: string; fremd?: boolean; karte?: boolean }) {
  const pdf = <PdfVorschau src={`/api/rechnung/${id}/pdf`} title={title} />;
  if (fremd === false) return pdf;
  const vorschau = (
    <ERechnungVorschau key={id} id={id} lade={ladeERechnung} original={() => pdf} hatPdf anhangAdresse={(nr) => `/api/rechnunganhang-erechnung/${id}/${nr}`} />
  );
  return karte ? (
    <section className="card rechnung-darstellung" aria-label="Rechnung">
      {vorschau}
    </section>
  ) : (
    vorschau
  );
}
