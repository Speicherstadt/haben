import { flaecheMoeglich, flaechenRechnung, formatDecimal } from "@haben/core";
import { useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "../../../components/Icon.tsx";
import type { ActionMenuItem } from "../../../components/MoreActionsMenu.tsx";
import { privatErlaubt } from "./-beleg-davon-privat.tsx";
import { flaecheAendern, flaecheLesen, flaecheFehler, LEERE_FLAECHE, type FlaecheText } from "./-beleg-flaeche.ts";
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

/** Die Rechnung mit dem aufgerundeten Satz hervorgehoben, wie im Entwurf zu #2721 */
function Rechnung({ id, flaeche }: { id: string; flaeche: FlaecheText }) {
  const gelesen = flaecheFehler(flaeche) ? null : flaecheLesen(flaeche);
  if (!gelesen) return null;
  const text = flaechenRechnung(gelesen);
  const teil = /aufgerundet auf [\d.,]+ %/.exec(text)?.[0];
  if (!teil)
    return (
      <span id={id} className="flaeche-rechnung small muted">
        {text}
      </span>
    );
  const [vor, nach] = text.split(teil);
  return (
    <span id={id} className="flaeche-rechnung small muted">
      {vor}
      <strong>{teil}</strong>
      {nach}
    </span>
  );
}

export function FlaecheZeile({ f, p, nummer, entfernen }: { f: DocumentFormState; p: PositionState; nummer: number; entfernen: () => void }) {
  const { readOnly, error, updatePosition, positionen } = f;
  // Wie beim Prozentsatz meldet die Zeile einen Fehler erst nach dem Verlassen, nicht beim ersten Tastendruck
  const [verlassen, setVerlassen] = useState(false);
  // Mit dem Fokus in einem der Felder sagt der Screenreader beim Korrigieren nichts mitten ins Tippen
  const [imFeld, setImFeld] = useState(false);
  const basis = f.reverseCharge ? "netto" : f.basis;
  const position = positionVon(positionen, p);
  if (!position || !p.flaeche) return null;
  const flaeche = p.flaeche;
  const id = `position-privat-${p.key}`;
  const gesamtId = `position-privat-gesamt-${p.key}`;
  const ausgefuellt = flaeche.business.trim() !== "" && flaeche.total.trim() !== "";
  const fehlerBeimVerlassen = verlassen && ausgefuellt && position.net !== null ? anteilFehler(position, p, basis) : null;
  const fehler = error(id) ?? fehlerBeimVerlassen;
  const privat = fehler ? null : entnahme(position, p, basis);
  const brutto = basis === "brutto";
  const entnahmeBetrag = privat && (brutto ? privat.net + privat.tax : privat.net);
  const aendern = (teil: Partial<FlaecheText>) => updatePosition(p.key, flaecheAendern({ ...flaeche, ...teil }));
  const leer = flaeche.business.trim() === "" && flaeche.total.trim() === "";
  const hinweisId = `${id}-hinweis`;
  const rechnungId = `${id}-rechnung`;
  const beschrieben = fehler ? `${id}-fehler` : leer ? hinweisId : flaecheFehler(flaeche) ? undefined : rechnungId;
  const feld = (feldId: string, wert: string, label: string, teil: keyof FlaecheText) => (
    <span className="flaeche-feld">
      <input
        id={feldId}
        className="zeilen-feld num"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        value={wert}
        readOnly={readOnly}
        aria-invalid={fehler ? true : undefined}
        aria-describedby={beschrieben}
        onChange={(e) => {
          // Steht kein Fehler da, meldet eine neue Eingabe erst das nächste Verlassen; einen Fehler räumt die Korrektur gleich ab
          if (!fehler) setVerlassen(false);
          aendern({ [teil]: e.target.value });
        }}
        onFocus={() => setImFeld(true)}
        onBlur={() => {
          setImFeld(false);
          setVerlassen(true);
        }}
      />
      <span aria-hidden="true">qm</span>
    </span>
  );
  return (
    <div className="position-row position-anteil position-flaeche" data-position={p.key}>
      <div className="position-griff" />
      <div className="flaeche-block">
        <div className="flaeche-felder">
          <span className="flaeche-name">davon privat nach Fläche</span>
          {/* Zwei Teile, die nur als Ganzes umbrechen: „[14,77 qm] betrieblich“ und „von [80,42 qm]“ */}
          <span className="flaeche-teil">
            {feld(id, flaeche.business, `Betriebliche Fläche Position ${nummer} in Quadratmetern`, "business")}
            <span aria-hidden="true">betrieblich</span>
          </span>
          <span className="flaeche-teil">
            <span aria-hidden="true">von</span>
            {feld(gesamtId, flaeche.total, `Ganze Fläche Position ${nummer} in Quadratmetern`, "total")}
          </span>
        </div>
        {fehler ? (
          <span
            key={imFeld ? "im-feld" : "verlassen"}
            id={`${id}-fehler`}
            className="field-error"
            role={fehler === fehlerBeimVerlassen && !imFeld ? "alert" : undefined}
          >
            {fehler}
          </span>
        ) : leer ? (
          <span id={hinweisId} className="field-hint">
            Betrieblicher Raum und ganze Wohnung in qm, etwa 14,77 von 80,42.
          </span>
        ) : (
          <Rechnung id={rechnungId} flaeche={flaeche} />
        )}
      </div>
      <div className="position-betrag flaeche-entnahme">
        <ZellenName>Privat {brutto ? "brutto" : "netto"}</ZellenName>
        <input
          className="zeilen-feld num"
          aria-label={`Entnahme Position ${nummer} ${brutto ? "brutto" : "netto"}${f.foreign ? ` in ${f.currencyCode}` : " in Euro"}`}
          value={entnahmeBetrag !== null ? formatDecimal(entnahmeBetrag) : ""}
          placeholder="–"
          aria-describedby={entnahmeBetrag === null ? (fehler ? `${id}-fehler` : leer ? hinweisId : undefined) : undefined}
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
  );
}
