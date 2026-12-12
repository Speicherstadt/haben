import { discountedLineAmount, formatCurrency, ITEM_NUMBER_MAX } from "@haben/core";
import { type ReactNode, useState } from "react";
import { articleTexts, type LineState, nullPosition, type PositionsFeld, positionsFehler, positionsSchluessel, sameText } from "../lib/editor-lines.ts";
import { unitOptions } from "../lib/units.ts";
import { canRemoveLine, KindTag, kindActions, mainNumberOf, PositionsNummer, positionNumbers, removeLine } from "./AngebotsPositionen.tsx";
import { LineArbeitskosten } from "./ArbeitskostenField.tsx";
import { ArticleCombobox } from "./ArticleCombobox.tsx";
import { Icon } from "./Icon.tsx";
import { BeschreibungErgaenzen, LineBeschreibung } from "./LineBeschreibung.tsx";
import { LineAmount, LineCell } from "./LineCell.tsx";
import { LineHiddenPrice, lineLayoutActions } from "./LineLayout.tsx";
import { MoreActionsMenu } from "./MoreActionsMenu.tsx";
import { NullHinweis, nullHinweisId, PositionsMeldungen, zellenAttribute } from "./PositionsFehler.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Eine Position im Editor von Rechnung und Angebot: Bezeichnung mit Artikelsuche, Beschreibung, Zahlen und Knöpfe

/** Spaltenkopf und Name am Handy: ob die Einzelpreise netto oder brutto gelten (#358) */
export const einzelpreisKopf = (brutto: boolean) => `Einzelpreis ${brutto ? "brutto" : "netto"}`;

/**
 * aria-Attribute einer Zelle der Position; rot schon vor der Meldung, sobald die Position verlassen wurde. Mit `hinweis`
 * verweist die Zelle zusätzlich auf den Hinweis zur Position zu 0,00 € (`NullHinweis`)
 */
function zellenFehler(editor: InvoiceEditorModel, line: LineState) {
  const fehler = positionsFehler(line);
  const meldung = (feld: PositionsFeld) => editor.error(positionsSchluessel(line.key, feld));
  return {
    meldung,
    zelle: (feld: PositionsFeld, hinweis = false) =>
      zellenAttribute(meldung, line.key, feld, editor.showError(line.key) && fehler[feld] !== null, hinweis ? nullHinweisId(line.key) : undefined),
  };
}

/**
 * Eine Position: vorn Bezeichnung, Beschreibung und die Knöpfe zum Ergänzen, dahinter die Zahlen und Knöpfe. Ob beides
 * nebeneinander, untereinander oder die Zahlen in zwei Reihen stehen, entscheidet die Breite der Karte (styles.css, #358)
 */
export function EditorLineRow(props: { editor: InvoiceEditorModel; line: LineState; index: number; nummer: string; alone: boolean; griff: ReactNode }) {
  const { editor, line, index, nummer, alone, griff } = props;
  const { editable, quote, updateLine } = editor;
  const { meldung, zelle } = zellenFehler(editor, line);
  // Eine leere Beschreibung steht als Knopf da (#358). Einmal gezeigt, bleibt das Feld, auch wieder geleert: Jede Eingabe
  // hält es offen, sonst verschwände ein vorbelegtes Feld (Artikel, gespeicherter Entwurf) unter dem Fokus
  const [offen, setOffen] = useState(false);
  const oeffnen = () => setOffen(true);
  const zeigt = line.detail !== "" || offen;
  return (
    <div className={quote && line.kind ? `line-row with-discount line-${line.kind}` : "line-row with-discount"} data-line-key={line.key}>
      {quote && <KindTag kind={line.kind} mainNumber={line.kind === "alternative" ? mainNumberOf(nummer) : null} />}
      <div className="line-main">
        <LineTitle editor={editor} line={line} nummer={nummer} beschreibung={zelle("beschreibung")} griff={griff} />
        {zeigt && (
          <LineBeschreibung
            nummer={nummer}
            value={line.detail}
            fokus={offen && line.detail === ""}
            onChange={(detail) => {
              oeffnen();
              updateLine(line.key, { detail });
            }}
          />
        )}
        {editable && !zeigt && (
          <div className="line-ergaenzen">
            <BeschreibungErgaenzen nummer={nummer} onClick={oeffnen} />
          </div>
        )}
      </div>
      <LineZahlen {...props} zelle={zelle} />
      {line.hidePrice && <LineHiddenPrice quote={quote} alone={alone} />}
      {nullPosition(editor.parsed[index]!) && <NullHinweis lineKey={line.key} />}
      <PositionsMeldungen meldung={meldung} lineKey={line.key} />
    </div>
  );
}

/** Zahlen der Position in der Folge des Spaltenkopfs: Menge, Einheit, Einzelpreis, USt, Rabatt, Betrag, dann die Knöpfe */
function LineZahlen(props: { editor: InvoiceEditorModel; line: LineState; index: number; nummer: string; zelle: ReturnType<typeof zellenFehler>["zelle"] }) {
  const { editor, line, index, nummer, zelle } = props;
  const { amountLabel, currencyCode, fixedRate, grossPrices, markTouched, parsed, quote, units, updateLine } = editor;
  const p = parsed[index]!;
  return (
    <div className="line-zahlen">
      <LineCell label="Menge">
        <input
          className="num"
          inputMode="decimal"
          aria-label={`Menge Position ${nummer}`}
          value={line.quantity}
          onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
          onBlur={() => markTouched(line.key)}
          {...zelle("menge")}
        />
      </LineCell>
      <LineCell label="Einheit">
        {/* biome-ignore lint/plugin: Zeile einer Positionstabelle: Spaltenkopf und aria-label benennen die Zelle, ein Feldname je Zelle gäbe jeder Zeile eine Hülle `.field` */}
        <select aria-label={`Einheit Position ${nummer}`} value={line.unit} onChange={(e) => updateLine(line.key, { unit: e.target.value })}>
          {unitOptions(units, line.unit).map((unit) => (
            <option key={unit}>{unit}</option>
          ))}
        </select>
      </LineCell>
      <LineCell label={einzelpreisKopf(grossPrices)}>
        <input
          className="num"
          inputMode="decimal"
          aria-label={`${einzelpreisKopf(grossPrices)} Position ${nummer} in ${currencyCode === "EUR" ? "Euro" : currencyCode}`}
          value={line.unitPrice}
          placeholder="0,00"
          onChange={(e) => updateLine(line.key, { unitPrice: e.target.value })}
          onBlur={() => markTouched(line.key)}
          {...zelle("einzelpreis", nullPosition(p))}
        />
      </LineCell>
      <LineCell label="USt">
        {/* biome-ignore lint/plugin: Zeile einer Positionstabelle: Spaltenkopf und aria-label benennen die Zelle, ein Feldname je Zelle gäbe jeder Zeile eine Hülle `.field` */}
        <select
          aria-label={`Steuersatz Position ${nummer}`}
          value={line.taxRate}
          disabled={fixedRate !== null}
          onChange={(e) => updateLine(line.key, { taxRate: Number(e.target.value) as 1900 | 700 | 0 })}
        >
          <option value={1900}>19 %</option>
          <option value={700}>7 %</option>
          <option value={0}>0 %</option>
        </select>
      </LineCell>
      {/* Immer da statt hinter „Rabatt hinzufügen“: Die Spalte steht so in jeder Position gleich */}
      <LineCell label="Rabatt">
        <input
          className="num"
          value={line.discount}
          placeholder="z. B. 10 %"
          autoComplete="off"
          aria-label={`Rabatt Position ${nummer}, Prozent oder Betrag`}
          {...zelle("rabatt")}
          onChange={(e) => updateLine(line.key, { discount: e.target.value })}
          onBlur={() => markTouched(line.key)}
        />
      </LineCell>
      <LineAmount label={amountLabel}>
        {p.valid ? formatCurrency(discountedLineAmount(p), currencyCode) : "–"}
        {quote && line.kind && <span className="line-not-in-total">nicht in der Angebotssumme</span>}
      </LineAmount>
      <LineActions editor={editor} line={line} index={index} nummer={nummer} p={p} />
    </div>
  );
}

/** Artikelnummer und Beschreibung mit Artikelsuche */
function LineTitle({
  editor,
  line,
  nummer,
  beschreibung,
  griff,
}: {
  editor: InvoiceEditorModel;
  line: LineState;
  nummer: string;
  beschreibung: ReturnType<typeof zellenAttribute>;
  griff: ReactNode;
}) {
  const { arbeitskostenAusweisen, articles, markTouched, openNewArticle, pickArticle, updateLine } = editor;
  return (
    <div className={arbeitskostenAusweisen ? "line-title with-kind" : "line-title"}>
      {/* Griff und Nummer (wie die Spalte „Pos.“ auf dem Blatt: 3, im Angebot 1a, gegliedert 2.1, #2259) in einer Vorspalte
          fester Breite: Art.-Nr., Beschreibung und Zahlen beginnen so in jeder Position an derselben Kante */}
      <span className="line-vorspalte">
        {griff}
        <PositionsNummer nummer={nummer} />
      </span>
      <input
        className="line-item"
        placeholder="Art.-Nr."
        aria-label={`Artikelnummer Position ${nummer} (optional)`}
        value={line.itemNumber}
        maxLength={ITEM_NUMBER_MAX}
        autoComplete="off"
        onChange={(e) => updateLine(line.key, { itemNumber: e.target.value })}
      />
      <ArticleCombobox
        label={`Bezeichnung Position ${nummer}`}
        placeholder={`Position ${nummer}`}
        value={line.description}
        articles={articles}
        invalid={beschreibung["aria-invalid"] === true}
        describedBy={beschreibung["aria-describedby"]}
        onInput={(description) => updateLine(line.key, { description })}
        onPick={(article) => pickArticle(line.key, article)}
        onCreate={(description) => openNewArticle(line, description)}
        onBlur={() => markTouched(line.key)}
      />
      {arbeitskostenAusweisen && (
        <LineArbeitskosten nummer={nummer} value={line.arbeitskosten} onChange={(arbeitskosten) => updateLine(line.key, { arbeitskosten })} />
      )}
    </div>
  );
}

/**
 * Als Artikel speichern und Entfernen. Steht die Position schon im Katalog, fehlt „Als Artikel speichern“; stimmt sie
 * nicht, meldet der Knopf die Fehler an ihren Feldern. An der einzigen Position fehlt „Entfernen“ (DESIGN.md, Gesperrte
 * Knöpfe)
 */
function LineActions(props: { editor: InvoiceEditorModel; line: LineState; index: number; nummer: string; p: InvoiceEditorModel["parsed"][number] }) {
  const { editor, line, index, nummer, p } = props;
  const { articles, busy, grossPrices, language, lines, pruefePosition, quote, storeAsArticle, updateLine } = editor;
  // Verglichen mit den Texten, die der Artikel in der Sprache des Belegs einfügt (#2150)
  const inCatalog = articles.some(
    (a) =>
      sameText(articleTexts(a, language).description, p.description) &&
      sameText(articleTexts(a, language).detail, p.detail) &&
      a.number === p.itemNumber &&
      a.unitPrice === p.unitPrice &&
      a.unit === p.unit &&
      a.priceIncludesTax === grossPrices,
  );
  return (
    <div className="line-actions">
      {!inCatalog && (
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={`Position ${nummer} als Artikel speichern`}
          disabled={busy}
          onClick={() => pruefePosition(line.key) && storeAsArticle(p)}
        >
          <Icon name="bookmark" size={16} />
        </button>
      )}
      {canRemoveLine(editor, index) ? (
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-danger"
          aria-label={`Position ${nummer} entfernen`}
          onClick={() => removeLine(editor, line.key)}
        >
          <Icon name="close" size={16} />
        </button>
      ) : (
        // Leerer Platz statt „Entfernen“, damit „Als Artikel speichern“ an seiner Stelle bleibt
        <span className="btn-icon" aria-hidden="true" />
      )}
      <MoreActionsMenu
        label={`Mehr zu Position ${nummer}`}
        items={[
          ...lineLayoutActions(line, (patch) => updateLine(line.key, patch)),
          ...(quote ? kindActions(editor, index, positionNumbers(lines, quote, editor.groupedNumbering)) : []),
        ]}
        ghost
      />
    </div>
  );
}
