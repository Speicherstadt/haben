import { type Cents, formatEuro } from "@haben/core";
import { useState } from "react";
import { flaecheZeileFehler, type FlaecheText } from "../lib/flaeche.ts";
import { FlaecheBlock } from "./FlaecheBlock.tsx";
import { Icon } from "./Icon.tsx";

/*
 * Die Unterzeile „davon privat nach Fläche“ an einer Position des Dauerbelegs (#2812): dieselben Felder wie am Beleg
 * (FlaecheBlock), daneben die Entnahme, die aus dem Satz folgt, und das × zum Entfernen. Die Entnahme rechnet das Formular
 * beim Speichern aus denselben Zahlen; hier steht sie, damit man vorher sieht, was entsteht.
 */
export function DauerbelegFlaeche({
  id,
  flaeche,
  nummer,
  kategorie,
  entnahme,
  steuerAusgewiesen,
  fehler,
  entfernen,
  onAendern,
}: {
  id: string;
  flaeche: FlaecheText;
  nummer: number;
  /** Kategorie der Ausgangsposition: eine Fläche gibt es nur bei Miete */
  kategorie: string;
  /** Netto und Steuer der Entnahme, wie `flaechenTeile` sie rechnet; null, solange die Fläche nicht gilt */
  entnahme: { net: Cents; tax: Cents } | null;
  steuerAusgewiesen: boolean;
  fehler?: string | undefined;
  entfernen: () => void;
  onAendern: (teil: Partial<FlaecheText>) => void;
}) {
  // Wie beim Betrag meldet die Zeile ihren Fehler erst nach dem Verlassen, nicht beim ersten Tastendruck
  const [verlassen, setVerlassen] = useState(false);
  const ausgefuellt = flaeche.business.trim() !== "" && flaeche.total.trim() !== "";
  return (
    <div className="dauerbeleg-flaeche">
      <FlaecheBlock
        id={id}
        flaeche={flaeche}
        nummer={nummer}
        fehler={fehler}
        fehlerBeimVerlassen={ausgefuellt ? flaecheZeileFehler(kategorie, flaeche) : null}
        verlassen={verlassen}
        onVerlassen={setVerlassen}
        onAendern={onAendern}
      />
      <div className="dauerbeleg-entnahme">
        <span className="small muted">Entnahme</span>
        <span className="num">{entnahme ? formatEuro(entnahme.net) : "–"}</span>
        {steuerAusgewiesen && <span className="num small muted">+ {entnahme ? formatEuro(entnahme.tax) : "–"} Umsatzsteuer</span>}
      </div>
      <button
        type="button"
        className="btn btn-ghost btn-icon btn-danger"
        aria-label={`Privatanteil nach Fläche Position ${nummer} entfernen`}
        onClick={entfernen}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
