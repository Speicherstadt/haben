import type { ERechnungDarstellung } from "@haben/dokumente";
import { type ReactNode, useState } from "react";
import { useVorschauDaten } from "./DokumentVorschau.tsx";
import { type AnhangAdresse, ERechnungAnsicht } from "./ERechnungAnsicht.tsx";
import { Icon } from "./Icon.tsx";
import { NewTabLink } from "./NewTabLink.tsx";
import { Segmented } from "./Segmented.tsx";

/** Warum das Original statt der Darstellung zu sehen ist */
export type OhneDarstellung = "keine" | "unlesbar" | "zu_gross";

/**
 * Die Darstellung aus dem XML (#3902), mit `pdf` umschaltbar auf das sichtbare PDF. MINIMUM und BASIC-WL sind keine
 * E-Rechnung, dort ist das PDF die Rechnung und zuerst gewählt.
 */
export function ERechnungOderPdf({
  daten,
  pdf,
  anhangAdresse,
}: {
  daten: Extract<ERechnungDarstellung, { art: "ansicht" }>;
  pdf?: ReactNode;
  anhangAdresse?: AnhangAdresse | undefined;
}) {
  const [wahl, setWahl] = useState<"erechnung" | "pdf" | null>(null);
  const darstellung = <ERechnungAnsicht ansicht={daten.ansicht} anhangAdresse={anhangAdresse} />;
  // Steht über dem Umschalter: Bei MINIMUM und BASIC-WL ist zuerst das PDF gewählt
  const warnung = daten.ansicht.keineERechnung && (
    <div className="banner banner-warn" role="note">
      <Icon name="alert" />
      <span>Das Profil MINIMUM oder BASIC-WL ist keine E-Rechnung im Sinne des Umsatzsteuergesetzes.</span>
    </div>
  );
  if (!pdf)
    return warnung ? (
      <div className="beleg-mit-e-rechnung">
        {warnung}
        {darstellung}
      </div>
    ) : (
      darstellung
    );
  const gewaehlt = wahl ?? (daten.ansicht.keineERechnung ? "pdf" : "erechnung");
  return (
    <div className="beleg-mit-e-rechnung">
      {warnung}
      <Segmented
        label="Darstellung der Rechnung"
        value={gewaehlt}
        onChange={setWahl}
        options={[
          { value: "erechnung", label: "E-Rechnung", name: "Darstellung aus dem XML" },
          { value: "pdf", label: "PDF", name: "Sichtbares PDF" },
        ]}
      />
      {gewaehlt === "pdf" ? pdf : darstellung}
    </div>
  );
}

/**
 * Lädt die Darstellung zu einer gespeicherten Datei. `original` zeigt die Datei selbst, `ohne` sagt, warum es allein dabei
 * bleibt. Mit `sofort` steht sie schon vor der Antwort da: für Dateien, die aller Voraussicht nach keine E-Rechnung tragen.
 */
export function ERechnungVorschau({
  id,
  lade,
  original,
  hatPdf,
  dateiLink,
  sofort,
  anhangAdresse,
}: {
  id: string;
  lade: (id: string) => Promise<ERechnungDarstellung>;
  original: (ohne?: OhneDarstellung) => ReactNode;
  hatPdf: boolean;
  /** Ein XML hat keine Vorschau: Lässt sich die Darstellung nicht laden, bleibt nur dieser Link */
  dateiLink?: string;
  sofort?: boolean;
  anhangAdresse?: AnhangAdresse;
}) {
  const { daten, fehler } = useVorschauDaten(id, lade, id);
  if (!daten && !fehler && !sofort)
    return (
      <p className="muted beleg-laedt" role="status">
        Vorschau wird geladen …
      </p>
    );
  if (fehler) {
    return (
      <div className="beleg-mit-e-rechnung">
        <div className="banner banner-warn" role="alert">
          <Icon name="alert" />
          <span>
            Die E-Rechnung ließ sich nicht laden. Lade die Seite neu.
            {!hatPdf && dateiLink && (
              <>
                {" "}
                <NewTabLink href={dateiLink}>Datei öffnen</NewTabLink>
              </>
            )}
          </span>
        </div>
        {/* Ohne Link auf die Datei zeigt `original` sie selbst, auch eine XML im Rahmen des Archivs */}
        {(hatPdf || !dateiLink) && original()}
      </div>
    );
  }
  if (daten?.art !== "ansicht") return original(daten?.art);
  return <ERechnungOderPdf daten={daten} pdf={hatPdf ? original() : undefined} anhangAdresse={anhangAdresse} />;
}
