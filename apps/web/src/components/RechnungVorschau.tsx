import { getRechnungERechnung } from "../server/functions/e-rechnung.ts";
import { ERechnungVorschau } from "./ERechnungVorschau.tsx";
import { PdfVorschau } from "./PdfVorschau.tsx";

const ladeERechnung = (id: string) => getRechnungERechnung({ data: id });

/**
 * Gespeichertes PDF einer Rechnung; bei einer aus einem Fremdsystem übernommenen E-Rechnung (`fremd`) ihre Darstellung aus
 * dem XML, umschaltbar auf das PDF (#3902). Ohne Angabe zu `fremd` entscheidet erst die Antwort.
 * `karte` auf der Seite der Rechnung, wo die Darstellung sonst frei in der Spalte
 * stünde. Mit `nurXml` (#4203) gibt es kein PDF, nur die Darstellung und die XML-Datei.
 */
export function RechnungVorschau({ id, title, fremd, nurXml, karte }: { id: string; title: string; fremd?: boolean; nurXml?: boolean; karte?: boolean }) {
  const pdf = <PdfVorschau src={`/api/rechnung/${id}/pdf`} title={title} />;
  if (fremd === false) return pdf;
  const vorschau = (
    <ERechnungVorschau
      key={id}
      id={id}
      lade={ladeERechnung}
      original={() => (nurXml ? null : pdf)}
      hatPdf={!nurXml}
      dateiLink={nurXml ? `/api/rechnung/${id}/xml?download` : undefined}
      anhangAdresse={(nr) => `/api/rechnunganhang-erechnung/${id}/${nr}`}
    />
  );
  return karte ? (
    <section className="card rechnung-darstellung" aria-label="Rechnung">
      {vorschau}
    </section>
  ) : (
    vorschau
  );
}
