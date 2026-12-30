import type { ERechnungDarstellung } from "@haben/dokumente";
import { useEffect, useState } from "react";
import { type DocumentPreview, useDocumentPreview } from "./DocumentPreview.tsx";
import { FILE_PREVIEW } from "../lib/vorschau.ts";
import { ERechnungOderPdf } from "./ERechnungVorschau.tsx";
import { Belegansicht } from "./Belegansicht.tsx";

/**
 * Wie beim Beleg (gleiche gemerkte Wahl und Breite): angeheftet neben dem Formular, sonst als Überblendung. Eine zweite
 * offene Karte zeigt ihr PDF nur als Überblendung.
 */
export function useUebernahmeVorschau(heftet: boolean): DocumentPreview {
  const preview = useDocumentPreview(FILE_PREVIEW, heftet);
  return heftet ? preview : { ...preview, canPin: false, pinned: false };
}

/** Die gewählte Datei in der Seitenansicht, eine E-Rechnung zuerst als Darstellung aus dem XML (#3902); „Öffnen“ zeigt sie aus dem Browser, immer als PDF, was auch immer drinsteht */
export function UebernahmeAnsicht({ file, eRechnung }: { file: File; eRechnung: ERechnungDarstellung | null }) {
  // Eine reine E-Rechnung (#4203) hat kein PDF: Es zählt allein die Darstellung aus dem XML
  const istXml = /\.xml$/i.test(file.name) || file.type.endsWith("/xml");
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const neu = URL.createObjectURL(new Blob([file], { type: "application/pdf" }));
    setUrl(neu);
    return () => URL.revokeObjectURL(neu);
  }, [file]);
  if (istXml) return eRechnung?.art === "ansicht" ? <ERechnungOderPdf daten={eRechnung} /> : null;
  if (!url) return null;
  const pdf = <Belegansicht quelle={{ art: "datei", datei: file }} oeffnen={url} />;
  // Noch ist nichts gespeichert, die Anhänge des XML stehen nur mit Namen da
  return eRechnung?.art === "ansicht" ? <ERechnungOderPdf daten={eRechnung} pdf={pdf} /> : pdf;
}
