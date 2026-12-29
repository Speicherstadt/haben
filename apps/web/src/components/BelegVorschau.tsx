import { type ReactNode, useState } from "react";
import { getBelegERechnung } from "../server/functions/e-rechnung.ts";
import { Belegansicht, type WortKlick } from "./Belegansicht.tsx";
import { useVorschauDaten } from "./DokumentVorschau.tsx";
import { ERechnungAnsicht } from "./ERechnungAnsicht.tsx";
import { Icon } from "./Icon.tsx";
import { NewTabLink } from "./NewTabLink.tsx";
import { Segmented } from "./Segmented.tsx";

/** `extractedBy` und `eRechnung` fehlen, wo der Aufrufer sie nicht kennt */
type Beleg = { id: string; mimeType: string; filename: string; extractedBy?: string | null; eRechnung?: boolean | null };

const ladeERechnung = (id: string) => getBelegERechnung({ data: id });

/**
 * Vorschau eines Belegs: bei einer E-Rechnung ihre Darstellung aus dem XML (#3902), bei ZUGFeRD umschaltbar auf das PDF;
 * sonst PDF und Bild in der Belegansicht (#2155), anderes als Weg zur Datei. Auf der Belegseite neben dem Formular, im
 * Fenster der Belegliste und auf der Bankseite in der Vorschau unter „Zugeordnet“ (#2187). `onWort` meldet ein
 * angeklicktes oder mit Enter gewähltes Wort eines PDF mit Textebene samt Lage und Seite; `wahl` steht über den Seiten (#2289).
 */
export function BelegVorschau(props: { beleg: Beleg; onWort?: WortKlick; wahl?: ReactNode }) {
  const { mimeType, id } = props.beleg;
  // key: Die Wahl E-Rechnung oder PDF gehört zu einem Beleg
  if (mimeType === "application/pdf" || mimeType === "application/xml") return <MitERechnung key={id} {...props} />;
  return <Datei {...props} />;
}

function MitERechnung(props: { beleg: Beleg; onWort?: WortKlick; wahl?: ReactNode }) {
  const { beleg } = props;
  const { daten, fehler } = useVorschauDaten(beleg.id, ladeERechnung, beleg.id);
  const [wahl, setWahl] = useState<"erechnung" | "pdf" | null>(null);
  const pdf = beleg.mimeType === "application/pdf";
  // Ein PDF, das nicht als E-Rechnung ausgelesen wurde, wartet nicht auf die Antwort: Es steht sofort da
  // `eRechnung` am Beleg: Die KI hat ihn neu ausgelesen, die Datei bleibt eine E-Rechnung (#4058)
  const erkannt = beleg.extractedBy === "zugferd" || beleg.extractedBy === "xrechnung" || beleg.eRechnung === true;
  // Bei einer Neuerfassung ohne eindeutiges Merkmal (null) entscheidet erst der Abruf der Vorschau.
  const sofort = pdf && beleg.extractedBy !== undefined && !erkannt && beleg.eRechnung !== null;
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
            {/* Ein XML hat keine Vorschau, hier bleibt nur die Datei selbst */}
            {!pdf && (
              <>
                {" "}
                <NewTabLink href={`/api/beleg/${beleg.id}`}>Datei öffnen</NewTabLink>
              </>
            )}
          </span>
        </div>
        {pdf && <Datei {...props} />}
      </div>
    );
  }
  if (daten?.art !== "ansicht") return <Datei {...props} grund={daten?.art} />;
  const darstellung = <ERechnungAnsicht belegId={beleg.id} ansicht={daten.ansicht} />;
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
  // MINIMUM und BASIC-WL sind keine E-Rechnung, dort ist das PDF die Rechnung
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
      {gewaehlt === "pdf" ? <Datei {...props} /> : darstellung}
    </div>
  );
}

const OHNE_DARSTELLUNG = {
  unlesbar: "Das XML dieser Rechnung lässt sich nicht lesen.",
  zu_gross: "Diese E-Rechnung ist zu groß für die Darstellung.",
  keine: null,
};

function Datei({ beleg, onWort, wahl, grund }: { beleg: Beleg; onWort?: WortKlick; wahl?: ReactNode; grund?: keyof typeof OHNE_DARSTELLUNG | undefined }) {
  const datei = `/api/beleg/${beleg.id}`;
  // key: Zoom, Drehung und geladene Seiten gehören zu einem Beleg, der nächste beginnt neu
  if (beleg.mimeType === "application/pdf") {
    return <Belegansicht key={beleg.id} quelle={{ art: "pdf", belegId: beleg.id }} oeffnen={datei} onWort={onWort} wahl={wahl} />;
  }
  if (beleg.mimeType.startsWith("image/") && beleg.mimeType !== "image/heic") {
    return <Belegansicht key={beleg.id} quelle={{ art: "bild", src: datei, alt: `Beleg ${beleg.filename}` }} oeffnen={datei} />;
  }
  return (
    <section className="card">
      <p className="muted" style={{ margin: 0 }}>
        {(grund && OHNE_DARSTELLUNG[grund]) ?? `Für ${beleg.mimeType === "application/xml" ? "dieses XML" : "dieses Format"} gibt es keine Vorschau.`}{" "}
        <NewTabLink href={datei}>Datei öffnen</NewTabLink>
      </p>
    </section>
  );
}
