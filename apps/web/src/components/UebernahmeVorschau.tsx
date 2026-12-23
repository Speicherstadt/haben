import { useEffect, useState } from "react";
import { type DocumentPreview, useDocumentPreview } from "./DocumentPreview.tsx";
import { PreviewButton } from "./PreviewButton.tsx";
import { FILE_PREVIEW } from "../lib/vorschau.ts";
import { useErsterPlatz } from "../lib/use-erster-platz.ts";
import { Belegansicht } from "./Belegansicht.tsx";

/**
 * Wie beim Beleg (gleiche gemerkte Wahl und Breite): angeheftet neben dem Formular, sonst als Überblendung. Eine zweite
 * offene Karte zeigt ihr PDF nur als Überblendung.
 */
export function useUebernahmeVorschau(mitDatei: boolean): DocumentPreview {
  const preview = useDocumentPreview(FILE_PREVIEW);
  const erster = useErsterPlatz(mitDatei);
  return erster ? preview : { ...preview, canPin: false, pinned: false };
}

/** Die gewählte Datei in der Seitenansicht; „Öffnen“ zeigt sie aus dem Browser, immer als PDF, was auch immer drinsteht */
export function UebernahmeAnsicht({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const neu = URL.createObjectURL(new Blob([file], { type: "application/pdf" }));
    setUrl(neu);
    return () => URL.revokeObjectURL(neu);
  }, [file]);
  return url && <Belegansicht quelle={{ art: "datei", datei: file }} oeffnen={url} />;
}

/** „Vorschau“ im Kartenkopf, am Handy „Beleg“ in der Leiste unten: Dort merkt sich die Überblendung diesen als Auslöser */
export function BelegKnopf({ preview, text }: { preview: DocumentPreview; text?: string }) {
  return (
    <PreviewButton
      text={text}
      preview={{
        ...preview,
        openOverlay: () => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.focus({ preventScroll: true });
          preview.openOverlay();
        },
      }}
    />
  );
}
