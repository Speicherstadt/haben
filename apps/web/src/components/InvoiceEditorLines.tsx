import { continuesQuoteBlock, discountedLineAmount, formatEuro, ITEM_NUMBER_MAX, LINE_DETAIL_MAX, lineSubtotals } from "@haben/core";
import type { ReactNode } from "react";
import { articleTexts, type LineState, nullPosition, type PositionsFeld, positionsFehler, positionsSchluessel, sameText } from "../lib/editor-lines.ts";
import { unitOptions } from "../lib/units.ts";
import { ArbeitskostenField, LineArbeitskosten } from "./ArbeitskostenField.tsx";
import { ArticleCombobox, CatalogCombobox } from "./ArticleCombobox.tsx";
import { Field } from "./Field.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { FormattedTextarea } from "./FormattedTextarea.tsx";
import { Icon } from "./Icon.tsx";
import { LineAmount, LineCell } from "./LineCell.tsx";
import { aloneInBundle, GroupedNumberingField, LineHiddenPrice, lineLayoutActions } from "./LineLayout.tsx";
import {
  AlternativeHinzufuegen,
  canRemoveLine,
  KindTag,
  kindActions,
  mainNumberOf,
  PositionHinzufuegen,
  PositionsNummer,
  positionNumbers,
  removeLine,
} from "./AngebotsPositionen.tsx";
import { ABSCHNITT_ID, gesamtrabattKurz } from "./invoice-editor-abschnitte.ts";
import { MoreActionsMenu } from "./MoreActionsMenu.tsx";
import { NullHinweis, nullHinweisId, PositionsMeldungen, zellenAttribute } from "./PositionsFehler.tsx";
import { PositionsZeilen } from "./PositionsZeilen.tsx";
import { PropertyRetentionField } from "./PropertyRetentionField.tsx";
import { TextBlockField } from "./TextBlockField.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";
import { BELEG_PLATZHALTER } from "@haben/core";

// Karte „Positionen“: Einleitung, je Zeile eine Position, Gesamtrabatt und Hinweis

export function InvoiceEditorLines({ editor }: { editor: InvoiceEditorModel }) {
  const {
    abschnitt,
    amountLabel,
    arbeitskostenAusweisen,
    articles,
    contactId,
    discountIssue,
    discountText,
    editable,
    groupedNumbering,
    grossPrices,
    insertArticle,
    intro,
    kindIssue,
    lines,
    note,
    propertyRetention,
    quote,
    setDiscountText,
    setGroupedNumbering,
    setIntro,
    setNote,
    setArbeitskostenAusweisen,
    setPropertyRetention,
    textBlocks,
    touch,
  } = editor;
  return (
    <section className="card card-editor" aria-labelledby="lines-heading">
      <h2 id="lines-heading">Positionen</h2>
      <TextBlockField
        label="Einleitung über den Positionen (optional)"
        kind="kopf"
        hint={editable ? PLATZHALTER_HINWEIS : undefined}
        value={intro}
        onChange={touch(setIntro)}
        blocks={textBlocks}
        contactId={contactId || null}
      />
      <div className="line-row with-discount head" aria-hidden="true">
        <div className="num">Menge</div>
        <div>Einheit</div>
        <div className="num">Einzelpreis</div>
        <div className="num">Rabatt</div>
        <div>USt</div>
        <div className="num">{amountLabel}</div>
        <div />
      </div>
      <SortierbarePositionen editor={editor} />
      {kindIssue && (
        <p className="field-error" role="alert" style={{ margin: 0 }}>
          {kindIssue}.
        </p>
      )}
      <div className="actions">
        <PositionHinzufuegen editor={editor} />
        {articles.length > 0 && <CatalogCombobox articles={articles} onPick={insertArticle} />}
      </div>
      <GroupedNumberingField lines={lines} checked={groupedNumbering} onChange={setGroupedNumbering} />
      <EinklappAbschnitt id={ABSCHNITT_ID.rabatt} titel="Gesamtrabatt" kurz={gesamtrabattKurz(discountText)} {...abschnitt("rabatt")}>
        <Field
          label="Gesamtrabatt (optional)"
          error={discountIssue}
          hint={
            discountIssue
              ? undefined
              : `Auf die Summe der Positionen nach ihren Rabatten, je Steuersatz anteilig; ein Betrag gilt ${grossPrices ? "brutto" : "netto"}. Skonto bleibt davon getrennt.`
          }
        >
          {(control) => (
            <input
              {...control}
              name="discount"
              value={discountText}
              placeholder="z. B. 5 % oder 100,00"
              onChange={(e) => touch(setDiscountText)(e.target.value)}
            />
          )}
        </Field>
      </EinklappAbschnitt>
      <TextBlockField
        label={quote ? "Hinweis auf dem Angebot (optional)" : "Hinweis auf der Rechnung (optional)"}
        kind="fuss"
        hint={editable ? PLATZHALTER_HINWEIS : undefined}
        value={note}
        onChange={touch(setNote)}
        blocks={textBlocks}
        contactId={contactId || null}
      />
      {!quote && <PropertyRetentionField checked={propertyRetention} onChange={touch(setPropertyRetention)} inherited={!editable} />}
      <ArbeitskostenField checked={arbeitskostenAusweisen} onChange={setArbeitskostenAusweisen} />
      {editable && (
        <p className="small muted" style={{ margin: 0 }}>
          Platzhalter in Einleitung und Hinweis, eingesetzt in der Vorschau und beim Festschreiben:{" "}
          {Object.entries(BELEG_PLATZHALTER)
            .map(([key, label]) => `{${key}} (${label})`)
            .join(", ")}
          .
        </p>
      )}
    </section>
  );
}

/** Im Angebot wandert eine Hauptposition mit ihren Alternativen (#358) */
const angebotsBlock = (list: LineState[], i: number) =>
  continuesQuoteBlock(
    list.map((l) => l.kind),
    i,
  );

/** Die Positionen, mit Griff zum Verschieben; Überschrift und Zwischensumme als eigene Zeilen (PositionsZeilen) */
function SortierbarePositionen({ editor }: { editor: InvoiceEditorModel }) {
  const { groupedNumbering, lines, parsed, quote, setDirty, setLines, updateLine } = editor;
  // Zwischensummen wie auf dem Blatt (#2084); eine unvollständige Position macht ihre Summe unbestimmt (NaN, angezeigt als „–“)
  const subtotals = lineSubtotals(
    parsed,
    (p) => (p.valid ? discountedLineAmount(p) : Number.NaN),
    (p) => !quote || p.kind === null,
    groupedNumbering,
  );
  const alone = aloneInBundle(parsed);
  const nummern = positionNumbers(lines, quote, groupedNumbering);
  return (
    <PositionsZeilen
      lines={lines}
      setLines={(update) => {
        setLines(update);
        setDirty(true);
      }}
      nummern={nummern}
      grouped={groupedNumbering}
      subtotals={subtotals}
      continuesLine={quote ? angebotsBlock : undefined}
      updateHeading={(key, heading) => updateLine(key, { heading })}
      renderLine={(line, index, griff) => (
        <EditorLineRow key={line.key} editor={editor} line={line} index={index} nummer={nummern[index]!} alone={alone.has(index)} griff={griff} />
      )}
      // Unter der letzten Alternative einer normalen Position (#358)
      unterBlock={(index) =>
        quote && lines[index]!.kind === null && <AlternativeHinzufuegen key="alternative" editor={editor} index={index} nummer={nummern[index]!} />
      }
    />
  );
}

/** Am Feld selbst, damit Screenreader ihn mit Einleitung und Hinweis vorlesen; die Liste steht unter den Positionen */
const PLATZHALTER_HINWEIS = "Platzhalter wie {nummer}, {betrag} oder {iban} setzt Haben in der Vorschau und beim Festschreiben ein; Liste unten.";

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

function EditorLineRow(props: { editor: InvoiceEditorModel; line: LineState; index: number; nummer: string; alone: boolean; griff: ReactNode }) {
  const { editor, line, index, nummer, alone, griff } = props;
  const { amountLabel, markTouched, parsed, quote, special, units, updateLine } = editor;
  const p = parsed[index]!;
  const { meldung, zelle } = zellenFehler(editor, line);
  return (
    <div className={quote && line.kind ? `line-row with-discount line-${line.kind}` : "line-row with-discount"} data-line-key={line.key}>
      {quote && <KindTag kind={line.kind} mainNumber={line.kind === "alternative" ? mainNumberOf(nummer) : null} />}
      <LineTitle editor={editor} line={line} nummer={nummer} beschreibung={zelle("beschreibung")} griff={griff} />
      <FormattedTextarea
        className="line-detail"
        rows={line.detail ? Math.min(6, line.detail.split("\n").length) : 1}
        placeholder="Text zur Position (optional, mehrzeilig)"
        aria-label={`Text zu Position ${nummer} (optional)`}
        value={line.detail}
        maxLength={LINE_DETAIL_MAX}
        onChange={(e) => updateLine(line.key, { detail: e.target.value })}
      />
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
      <LineCell label="Einzelpreis">
        <input
          className="num"
          inputMode="decimal"
          aria-label={`Einzelpreis Position ${nummer} in Euro`}
          value={line.unitPrice}
          placeholder="0,00"
          onChange={(e) => updateLine(line.key, { unitPrice: e.target.value })}
          onBlur={() => markTouched(line.key)}
          {...zelle("einzelpreis", nullPosition(p))}
        />
      </LineCell>
      <LineCell label="Rabatt">
        <input
          className="num"
          value={line.discount}
          placeholder="–"
          autoComplete="off"
          aria-label={`Rabatt Position ${nummer}, Prozent oder Betrag`}
          {...zelle("rabatt")}
          onChange={(e) => updateLine(line.key, { discount: e.target.value })}
          onBlur={() => markTouched(line.key)}
        />
      </LineCell>
      <LineCell label="USt">
        {/* biome-ignore lint/plugin: Zeile einer Positionstabelle: Spaltenkopf und aria-label benennen die Zelle, ein Feldname je Zelle gäbe jeder Zeile eine Hülle `.field` */}
        <select
          aria-label={`Steuersatz Position ${nummer}`}
          value={line.taxRate}
          disabled={special}
          onChange={(e) => updateLine(line.key, { taxRate: Number(e.target.value) as 1900 | 700 | 0 })}
        >
          <option value={1900}>19 %</option>
          <option value={700}>7 %</option>
          <option value={0}>0 %</option>
        </select>
      </LineCell>
      <LineAmount label={amountLabel}>
        {p.valid ? formatEuro(discountedLineAmount(p)) : "–"}
        {quote && line.kind && <span className="line-not-in-total">nicht in der Angebotssumme</span>}
      </LineAmount>
      <LineActions editor={editor} line={line} index={index} nummer={nummer} p={p} />
      {line.hidePrice && <LineHiddenPrice quote={quote} alone={alone} />}
      {nullPosition(p) && <NullHinweis lineKey={line.key} />}
      <PositionsMeldungen meldung={meldung} lineKey={line.key} />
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
  // Nummer wie in der Spalte „Pos.“ auf dem Blatt: 3, im Angebot 1a, gegliedert 2.1 (#2259)
  const selects = ["with-nummer", arbeitskostenAusweisen && "with-kind", griff && "with-griff"].filter(Boolean).join(" ");
  return (
    <div className={selects ? `line-title ${selects}` : "line-title"}>
      {griff}
      <PositionsNummer nummer={nummer} />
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
        label={`Beschreibung Position ${nummer}`}
        placeholder={`Beschreibung Position ${nummer}`}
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
