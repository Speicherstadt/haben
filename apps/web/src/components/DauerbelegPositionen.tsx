import { flaecheMoeglich, formatEuro, PRIVATENTNAHME } from "@haben/core";
import type { Betragszeile } from "../lib/betragszeile.ts";
import { satzVergeben, zeilenKategorie } from "../lib/dauerbeleg.ts";
import { entnahmeAusFlaeche, flaecheAendern, LEERE_FLAECHE } from "../lib/flaeche.ts";
import { useWidthStep } from "../lib/use-width-step.ts";
import { CategoryCombobox } from "./CategoryCombobox.tsx";
import type { SteuerNachweis } from "./DauerbelegDokument.tsx";
import { DauerbelegFlaeche, flaecheMenuePunkt } from "./DauerbelegFlaeche.tsx";
import { type DauerbelegState, type Fehler, RATES, type Rate } from "./DauerbelegTeile.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { LineActions, LineHeader } from "./LineHeader.tsx";
import { Select } from "./Select.tsx";

/*
 * Karte „Positionen“ des Dauerbelegs (#355, DESIGN.md, Positionen eines Belegs): je Position eine Linie mit Nummer, ⋯ und
 * Mülleimer (LineHeader), darunter Kategorie, Steuersatz und Beträge, jedes Feld mit seinem Namen darüber. Eine Fläche steht
 * als Unterzeile unter ihrer Position (#2812). „Position hinzufügen“ unter einer Linie, darunter die Summen je Termin.
 */

/**
 * Ab dieser Breite der Liste stehen Kategorie, Satz und Beträge in einer Reihe: Satz 96 px, drei Beträge zu 120 px und die
 * Abstände lassen der Kategorie dann noch gut 200 px. Schmaler steht die Kategorie über den übrigen Feldern.
 */
export const positionenStep = (px: number) => (px >= 720 ? "breit" : "schmal");

export function DauerbelegPositionen(props: {
  v: DauerbelegState;
  error: Fehler;
  categories: { value: string; label: string }[];
  /** Kategorie, mit der die Vorlage geladen wurde: Eine Zeile, die sie trägt, folgt einem Wechsel (#2875) */
  geladen: string;
  amounts: Betragszeile[];
  /** Netto und Steuer je Zeile in Cent, wie eingegeben: daraus folgt die Entnahme an einer Fläche */
  parsed: readonly { net: number; tax: number }[];
  nachweis: SteuerNachweis;
  sums: { net: number; tax: number; gross: number };
  updateAmount: (key: number, patch: Partial<Omit<Betragszeile, "key">>) => void;
  removeAmount: (key: number) => void;
  /** Eine Zeile mit einem Satz, den ihre Kategorie noch nicht trägt (#2816) */
  addRate: (kategorie: string) => void;
  addFlaeche: (key: number) => void;
}) {
  const { v, error, geladen, amounts, nachweis, sums, addRate } = props;
  // Eine Entnahme mit Fläche steht als Unterzeile unter ihrer Position (#2812), nicht als eigene Position
  const sichtbar = amounts.filter((a) => !unterzeile(a));
  // Die Kategorie der Vorlage hat noch einen freien Satz: nur dann lässt sich eine Position hinzufügen (#2816)
  const satzFrei = RATES.some((r) => !satzVergeben(amounts, { gewaehlt: v.category, geladen }, r));
  // Breite der Liste statt Size-Container (#2611): breit stehen Kategorie, Satz und Beträge in einer Reihe
  const liste = useWidthStep(positionenStep);
  return (
    <section className="card positionen-karte" aria-labelledby="dauerbeleg-positionen">
      <h2 id="dauerbeleg-positionen">Positionen</h2>
      <div className="positionen dauerbeleg-positionen" ref={liste.ref} data-breite={liste.step}>
        {sichtbar.map((a, nr) => (
          <Position key={a.key} {...props} a={a} nummer={nr + 1} letzte={nr === sichtbar.length - 1} einzige={sichtbar.length === 1} />
        ))}
        {satzFrei ? (
          <div className="actions positionen-aktionen">
            <button
              type="button"
              className="btn"
              onClick={(event) => {
                const liste = event.currentTarget.closest(".dauerbeleg-positionen");
                addRate(v.category);
                // Der Knopf kann mit dem letzten freien Satz verschwinden: Der Fokus geht in die neue Position
                requestAnimationFrame(() => [...(liste?.querySelectorAll<HTMLElement>(".position-row .dauerbeleg-kategorie input") ?? [])].at(-1)?.focus());
              }}
            >
              <Icon name="plus" size={16} />
              Position hinzufügen
            </button>
          </div>
        ) : (
          // Kein loser Text in `.actions` (DESIGN.md, Gesperrte Knöpfe): Der Satz steht an der Stelle der Knopfzeile
          <p className="small muted positionen-aktionen" style={{ margin: 0 }}>
            Jeder Steuersatz steht je Kategorie einmal.
          </p>
        )}
      </div>
      <table className="summen-tabelle dauerbeleg-summen">
        <caption className="visually-hidden">Summe je Beleg</caption>
        <tbody>
          <tr>
            <th scope="row">Netto</th>
            <td className="num">{formatEuro(sums.net)}</td>
          </tr>
          {nachweis !== "keine" && (
            <tr>
              <th scope="row">Umsatzsteuer</th>
              <td className="num">{formatEuro(sums.tax)}</td>
            </tr>
          )}
          <tr className="summen-gesamt">
            <th scope="row">Gesamt je Beleg</th>
            <td className="num">{formatEuro(sums.gross)}</td>
          </tr>
        </tbody>
      </table>
      {error("summe") && sichtbar.length === 0 && <p className="field-error">{error("summe")}</p>}
    </section>
  );
}

/** Sätze, die eine Position anbietet: je Kategorie einmal, eine Position in einer anderen darf denselben tragen (#2816) */
export function satzAuswahl(amounts: readonly Betragszeile[], vorlage: { gewaehlt: string; geladen: string }, i: number) {
  const a = amounts[i]!;
  const eigene = zeilenKategorie(a.category, vorlage);
  return RATES.filter((r) => r === a.taxRate || !satzVergeben(amounts, vorlage, r, eigene, i)).map((r) => ({ value: String(r), label: `${r / 100} %` }));
}

/** Eine Entnahme mit Fläche hängt an ihrer Position (#2812) */
const unterzeile = (a: Betragszeile) => a.flaeche !== undefined && a.parentKey != null;

function Position(props: Parameters<typeof DauerbelegPositionen>[0] & { a: Betragszeile; nummer: number; letzte: boolean; einzige: boolean }) {
  const { v, error, categories, geladen, amounts, parsed, nachweis, updateAmount, removeAmount, addFlaeche, a, nummer, letzte, einzige } = props;
  const taxShown = nachweis === "ausweis";
  // Kleinbetragsrechnung: nur der Endbetrag je Satz, Haben teilt ihn auf (§ 35 Abs. 1 UStDV)
  const nurBrutto = nachweis === "kleinbetrag";
  const vorlage = { gewaehlt: v.category, geladen };
  // Ohne eigene Kategorie gilt die der Vorlage, eine Zeile mit der geladenen folgt ihrem Wechsel; die Auswahl zeigt, was gebucht
  // wird (#2816, #2875)
  const eigene = zeilenKategorie(a.category, vorlage);
  const anteile = amounts.filter((x) => unterzeile(x) && a.zeilenKey !== undefined && x.parentKey === a.zeilenKey);
  // Eine Entnahme unter der Position, auch eine nach Prozent aus #1975: Sie wird zur Zeile nach Fläche, nicht verdoppelt
  const entnahmeDa = amounts.some((x) => a.zeilenKey !== undefined && x.category === PRIVATENTNAHME && x.parentKey === a.zeilenKey);
  // Der Fehler zur Summe steht am letzten Betragsfeld, das man sieht
  const summe = letzte ? error("summe") : undefined;
  const betrag = (name: string, feld: "net" | "tax" | "gross", fehler: string | undefined) => (
    <Field label={name} error={fehler} className="dauerbeleg-betrag">
      {(control) => (
        <span className="feld-waehrung" data-waehrung="€">
          <input
            {...control}
            aria-label={`${name} Position ${nummer} in Euro`}
            inputMode="decimal"
            className="num"
            value={a[feld]}
            onChange={(e) => updateAmount(a.key, feld === "tax" ? { tax: e.target.value, taxTouched: true } : { [feld]: e.target.value })}
          />
        </span>
      )}
    </Field>
  );
  return (
    <div className="position-row">
      <LineHeader
        griff={null}
        nummer={String(nummer)}
        pos
        aktionen={
          <LineActions
            art="Position"
            nummer={String(nummer)}
            menue={
              flaecheMoeglich(eigene) ? [flaecheMenuePunkt({ flaeche: anteile.length > 0, entnahme: entnahmeDa, hinzufuegen: () => addFlaeche(a.key) })] : []
            }
            entfernen={einzige ? null : () => removeAmount(a.key)}
            // Bleibt eine Position ohne Knöpfe, nimmt „Position hinzufügen“ den Fokus, sonst die Kategorie der übrigen
            danach={() =>
              document.querySelector<HTMLElement>(".dauerbeleg-positionen .positionen-aktionen button") ??
              document.querySelector<HTMLElement>(".dauerbeleg-positionen .dauerbeleg-kategorie input")
            }
          />
        }
      />
      <div className="dauerbeleg-felder">
        <Field label="Kategorie" error={error(`kategorie-${a.key}`)} className="dauerbeleg-kategorie">
          {(control) => (
            <CategoryCombobox
              {...control}
              label={`Kategorie Position ${nummer}`}
              categories={categories}
              value={eigene}
              onChoose={(category) => updateAmount(a.key, { category: category === "" ? null : category })}
            />
          )}
        </Field>
        <Field label="Steuersatz" error={error(`satz-${a.key}`)} className="dauerbeleg-satz">
          {(control) => (
            <Select
              {...control}
              label={`Steuersatz Position ${nummer}`}
              value={String(a.taxRate)}
              options={satzAuswahl(amounts, vorlage, amounts.indexOf(a))}
              onChange={(satz) => updateAmount(a.key, { taxRate: Number(satz) as Rate })}
            />
          )}
        </Field>
        {!nurBrutto && betrag("Netto", "net", error(`netto-${a.key}`) ?? summe)}
        {taxShown && betrag("Umsatzsteuer", "tax", error(`steuer-${a.key}`))}
        {(taxShown || nurBrutto) && betrag("Brutto", "gross", error(`brutto-${a.key}`) ?? (nurBrutto ? summe : undefined))}
      </div>
      {anteile.map((anteil) => (
        <DauerbelegFlaeche
          key={anteil.key}
          id={`dauerbeleg-flaeche-${anteil.key}`}
          flaeche={anteil.flaeche!}
          nummer={nummer}
          kategorie={eigene}
          // Die Entnahme aus dem ganzen Betrag der Position (flaechenTeile, B2)
          entnahme={entnahmeAusFlaeche(parsed[amounts.indexOf(a)], anteil.flaeche ?? LEERE_FLAECHE)}
          steuerAusgewiesen={taxShown}
          fehler={error(`flaeche-${anteil.key}`)}
          entfernen={() => removeAmount(anteil.key)}
          onAendern={(teil) => updateAmount(anteil.key, { flaeche: flaecheAendern({ ...anteil.flaeche!, ...teil }).flaeche })}
        />
      ))}
    </div>
  );
}
