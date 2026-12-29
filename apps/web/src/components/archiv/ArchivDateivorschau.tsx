import type { ArchivSeitenquelle } from "../../lib/belegseiten.ts";
import { getArchivERechnung } from "../../server/functions/e-rechnung.ts";
import { Belegansicht } from "../Belegansicht.tsx";
import { ERechnungVorschau } from "../ERechnungVorschau.tsx";

const ladeERechnung = (id: string) => getArchivERechnung({ data: id });

/**
 * Datei eines Altbelegs oder Auftrags im Archiv: PDF und Bild in der Belegansicht wie ein Beleg, die Seiten eines PDF aus
 * der Archivquelle `archiv`; sonst (XML) im Rahmen ohne Rechte. Ein Altbeleg mit E-Rechnung zeigt ihre Darstellung (#3902).
 */
export function ArchivDateivorschau({
  datei,
  src,
  archiv,
}: {
  datei: { id: string; filename: string; mimeType: string };
  src: string;
  archiv: ArchivSeitenquelle;
}) {
  const pdf = datei.mimeType === "application/pdf";
  const original = pdf ? (
    <Belegansicht key={datei.id} quelle={{ art: "pdf", belegId: datei.id, archiv }} oeffnen={src} />
  ) : (
    <iframe className="doc-preview" src={src} title={`Datei ${datei.filename}`} sandbox="" />
  );
  // Aufträge haben keine Rechnung, ihre Dateien bleiben, wie sie sind
  if (archiv === "altbeleg" && (pdf || datei.mimeType === "application/xml")) {
    return (
      <ERechnungVorschau
        key={datei.id}
        id={datei.id}
        lade={ladeERechnung}
        original={() => original}
        hatPdf={pdf}
        dateiLink={src}
        anhangAdresse={(nr) => `/api/altbeleganhang/${datei.id}/${nr}`}
      />
    );
  }
  if (datei.mimeType.startsWith("image/")) {
    return <Belegansicht key={datei.id} quelle={{ art: "bild", src, alt: `Datei ${datei.filename}` }} oeffnen={src} />;
  }
  return original;
}
