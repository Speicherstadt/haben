import { getRechnungERechnung } from "../server/functions/e-rechnung.ts";
import { ERechnungVorschau } from "./ERechnungVorschau.tsx";
import { PdfVorschau } from "./PdfVorschau.tsx";

const ladeERechnung = (id: string) => getRechnungERechnung({ data: id });

/**
 * Gespeichertes PDF einer Rechnung; bei einer aus einem Fremdsystem übernommenen E-Rechnung ihre Darstellung aus dem XML,
 * umschaltbar auf das PDF (#3902). `fremd` false: Haben hat sie selbst geschrieben, das PDF steht sofort da; ohne Angabe
 * entscheidet erst die Antwort.
 */
export function RechnungVorschau({ id, title, fremd }: { id: string; title: string; fremd?: boolean }) {
  const pdf = <PdfVorschau src={`/api/rechnung/${id}/pdf`} title={title} />;
  if (fremd === false) return pdf;
  return (
    <ERechnungVorschau key={id} id={id} lade={ladeERechnung} original={() => pdf} hatPdf anhangAdresse={(nr) => `/api/rechnunganhang-erechnung/${id}/${nr}`} />
  );
}
