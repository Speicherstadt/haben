import type { ArchivSeitenquelle } from "../../lib/belegseiten.ts";
import { Seitenansicht } from "../Seitenansicht.tsx";

export function ArchivDateivorschau({
  datei,
  src,
  archiv,
}: {
  datei: { id: string; filename: string; mimeType: string };
  src: string;
  archiv: ArchivSeitenquelle;
}) {
  if (datei.mimeType === "application/pdf") {
    return <Seitenansicht key={datei.id} quelle={{ art: "pdf", belegId: datei.id, archiv }} oeffnen={src} />;
  }
  if (datei.mimeType.startsWith("image/")) {
    return <Seitenansicht key={datei.id} quelle={{ art: "bild", src, alt: `Datei ${datei.filename}` }} oeffnen={src} />;
  }
  return <iframe className="doc-preview" src={src} title={`Datei ${datei.filename}`} sandbox="" />;
}
