import { flaecheMoeglich, formatDecimal } from "@haben/core";
import { useState } from "react";
import { flushSync } from "react-dom";
import { FlaecheBlock } from "../../../components/FlaecheBlock.tsx";
import { Icon } from "../../../components/Icon.tsx";
import type { ActionMenuItem } from "../../../components/MoreActionsMenu.tsx";
import { arbeitszimmerStattMiete, arbeitszimmerStellen, privatErlaubt } from "./-beleg-davon-privat.tsx";
import { flaecheAendern, LEERE_FLAECHE, type FlaecheText } from "./-beleg-flaeche.ts";
import { nextPositionKey, type PositionState } from "./-beleg-positionen.ts";
import { ZellenName } from "./-beleg-positionen-zellen.tsx";
import { anteilFehler, anteilVon, entnahme, neuerAnteil, positionVon } from "./-beleg-privatanteil.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Unterzeile „davon privat nach Fläche“ nach dem Entwurf in #2721 (DESIGN.md: Sonderfälle auf Abruf): Name und zwei Flächen
 * in einer Zeile über Kategorie und Beschreibung, darunter die Rechnung mit der Rundung, grau hinterlegt. Die Entnahme steht
 * wie bei „davon privat“ in der Spalte Brutto, nur zum Lesen, daneben „wie oben“ und ×. Wer den Betrag ändern will, entfernt
 * die Zeile und spaltet den Anteil neu ab.
 */

/**
 * Der Menüpunkt „Privatanteil nach Fläche“, nur bei Kategorien für Räume. Steht schon „davon privat“ darunter, wird es
 * zur Zeile nach Fläche; der Fokus geht in die betriebliche Fläche.
 */
export function flaechePunkt(f: DocumentFormState, data: Detail, p: PositionState): ActionMenuItem | null {
  if (!privatErlaubt(data) || !flaecheMoeglich(p.category)) return null;
  const anteil = anteilVon(f.positionen, p.key);
  return {
    key: "flaeche",
    label: "Privatanteil nach Fläche",
    icon: "wallet",
    disabled: Boolean(anteil?.flaeche),
    hinweis: anteil?.flaeche ? "Steht schon als Zeile darunter" : anteil ? "Ersetzt den Privatanteil darunter" : undefined,
    onSelect: () => {
      const key = anteil?.key ?? nextPositionKey();
      const zeile = { ...neuerAnteil(p.key, key, "", p.taxRate), flaeche: LEERE_FLAECHE };
      flushSync(() =>
        f.setPositionen((prev) => {
          if (anteil) return prev.map((x) => (x.key === anteil.key ? zeile : x));
          const i = prev.findIndex((x) => x.key === p.key);
          return [...prev.slice(0, i + 1), zeile, ...prev.slice(i + 1)].map((x) => (x.key === p.key ? { ...x, vorschlag: false } : x));
        }),
      );
      f.setDirty(true);
      document.getElementById(`position-privat-${key}`)?.focus();
    },
  };
}

export function FlaecheZeile({ f, p, nummer, entfernen }: { f: DocumentFormState; p: PositionState; nummer: number; entfernen: () => void }) {
  const { readOnly, error, updatePosition, positionen } = f;
  // Wie beim Prozentsatz meldet die Zeile einen Fehler erst nach dem Verlassen, nicht beim ersten Tastendruck
  const [verlassen, setVerlassen] = useState(false);
  const basis = f.reverseCharge ? "netto" : f.basis;
  const position = positionVon(positionen, p);
  if (!position || !p.flaeche) return null;
  // Dieselbe Frage wie an „davon privat“: Eine Miete mit Flächenanteil ist der Regelfall der Wohnungsmiete (#2391)
  const arbeitszimmer = !readOnly ? arbeitszimmerStattMiete(positionen, p) : null;
  const flaeche = p.flaeche;
  const id = `position-privat-${p.key}`;
  const ausgefuellt = flaeche.business.trim() !== "" && flaeche.total.trim() !== "";
  const fehlerBeimVerlassen = ausgefuellt && position.net !== null ? anteilFehler(position, p, basis) : null;
  const fehler = error(id) ?? (verlassen ? fehlerBeimVerlassen : null);
  const privat = fehler ? null : entnahme(position, p, basis);
  const brutto = basis === "brutto";
  const entnahmeBetrag = privat && (brutto ? privat.net + privat.tax : privat.net);
  const aendern = (teil: Partial<FlaecheText>) => updatePosition(p.key, flaecheAendern({ ...flaeche, ...teil }));
  const leer = flaeche.business.trim() === "" && flaeche.total.trim() === "";
  return (
    <>
      <div className="position-row position-anteil position-flaeche" data-position={p.key}>
        <div className="position-griff" />
        <FlaecheBlock
          id={id}
          flaeche={flaeche}
          nummer={nummer}
          fehler={error(id)}
          fehlerBeimVerlassen={fehlerBeimVerlassen}
          verlassen={verlassen}
          onVerlassen={setVerlassen}
          readOnly={readOnly}
          onAendern={aendern}
        />
        <div className="position-betrag flaeche-entnahme">
          <ZellenName>Privat {brutto ? "brutto" : "netto"}</ZellenName>
          <input
            className="zeilen-feld num"
            aria-label={`Entnahme Position ${nummer} ${brutto ? "brutto" : "netto"}${f.foreign ? ` in ${f.currencyCode}` : " in Euro"}`}
            value={entnahmeBetrag !== null ? formatDecimal(entnahmeBetrag) : ""}
            placeholder="–"
            aria-describedby={entnahmeBetrag === null ? (fehler ? `${id}-fehler` : leer ? `${id}-hinweis` : undefined) : undefined}
            readOnly
          />
        </div>
        <div className="position-satz small muted">wie oben</div>
        <div className="position-aktionen">
          {!readOnly && (
            <button type="button" className="btn btn-ghost btn-icon" aria-label={`Privatanteil nach Fläche Position ${nummer} entfernen`} onClick={entfernen}>
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      </div>
      {arbeitszimmer && (
        <div className="position-vorschlag" role="group" aria-label="Kategorie für den betrieblichen Anteil">
          <Icon name="info" size={16} />
          <span className="position-vorschlag-text">{arbeitszimmer}</span>
          <span className="position-vorschlag-knoepfe">
            <button type="button" className="btn btn-sm" onClick={() => arbeitszimmerStellen(f, p)}>
              Kategorie auf Häusliches Arbeitszimmer stellen
            </button>
          </span>
        </div>
      )}
    </>
  );
}
