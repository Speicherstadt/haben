import { isCustomRate, MAX_BELEG_POSITIONEN, PRIVATENTNAHME } from "@haben/core";
import { type ReactNode, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { CategoryCombobox } from "../../../components/CategoryCombobox.tsx";
import { FundMarke } from "../../../components/Fundstellen.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { ausWahl, gruppeMitKonten, kategorienMitKonten, wahlWert } from "../../../components/KategorieMitKonten.ts";
import { kost1Auswahl } from "../../../components/KostenstelleWahl.tsx";
import { PositionGriff } from "../../../components/PositionGriff.tsx";
import { Segmented } from "../../../components/Segmented.tsx";
import { TaxRateField } from "../../../components/TaxRateField.tsx";
import { taxRateDate } from "../../../lib/tax-rate-field.ts";
import { SortableBlock, SortableList, useSortableList } from "../../../lib/use-sortable-list.tsx";
import { AnlageFelder } from "./-beleg-anlage.tsx";
import { BelegSummen } from "./-beleg-summen.tsx";
import { type Basis, istAnteil, type PositionState } from "./-beleg-positionen.ts";
import { entfernenUndFokus, PositionAktionen, positionHinzufuegen } from "./-beleg-positionen-aktionen.tsx";
import { AnteilZeile, PrivatVorschlag, vorgabe } from "./-beleg-davon-privat.tsx";
import { FlaecheZeile } from "./-beleg-flaeche-zeile.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";
import { KategorieHinweis } from "./-beleg-kategorie-hinweis.tsx";
import {
  istHandy,
  PositionBlatt,
  PositionBlattKontext,
  type PositionBlattSteuerung,
  PositionKnopf,
  useHandy,
  usePositionBlatt,
} from "./-beleg-positionen-handy.tsx";
import { betragKopf, KostenstelleZelle, ohneKostenstelle, positionsNummern, verschobenAnsage, ZellenName } from "./-beleg-positionen-zellen.tsx";

/*
 * Karte „Positionen“ (#1975): je Zeile Kategorie, Beschreibung, Betrag und Satz, darunter die Summen gegen den Beleg.
 * Ein Privatanteil steht als Zeile unter seiner Position und wandert mit ihr. Verschieben am Griff oder über dessen Menü.
 * Am Handy ist jede Position ein Knopf, ihre Felder stehen im Blatt (-beleg-positionen-handy.tsx).
 */

const BASEN: { value: Basis; label: string; name: string }[] = [
  { value: "brutto", label: "Brutto", name: "Beträge brutto" },
  { value: "netto", label: "Netto", name: "Beträge netto" },
];

export function Positionen({ f, data }: { f: DocumentFormState; data: Detail }) {
  const { fieldsDisabled, reverseCharge, basis, chooseBasis, category, readOnly } = f;
  const anzahlPositionen = f.positionen.filter((p) => !istAnteil(p)).length;
  // Am Handy die Position, deren Blatt offen ist
  const [offen, setOffen] = useState<number | null>(null);
  const blatt = useMemo<PositionBlattSteuerung>(
    () => ({
      zeigen: (key) => {
        if (istHandy()) flushSync(() => setOffen(key));
      },
      schliessen: () => setOffen(null),
    }),
    [],
  );
  return (
    // Der Schalter steht im legend; der Name der Gruppe bleibt trotzdem „Positionen“ (aria-labelledby)
    <fieldset className="card positionen-karte" disabled={fieldsDisabled} aria-labelledby="positionen-titel">
      <legend className="card-legend">
        <span id="positionen-titel">Positionen</span>
        {/* Bei § 13b und Erwerb zahlt man netto, dann gibt es nichts umzuschalten */}
        {!reverseCharge && !readOnly && (
          <span className="positionen-basis">
            <span className="small muted" aria-hidden="true">
              Beträge
            </span>
            <Segmented label="Beträge der Positionen" options={BASEN} value={basis} onChange={chooseBasis} disabled={fieldsDisabled} />
          </span>
        )}
      </legend>
      <KategorieHinweis f={f} data={data} />
      {f.locked && !data.cancellation && data.cancellationIssues.length === 0 && (
        // Ein gebuchter Beleg ist gesperrt; statt die Felder stillschweigend zu sperren, sagt die Seite warum (#1112). Nur, wenn
        // er sich stornieren lässt: Bei einem Anlagegut oder einem übernommenen Beleg nennt die Seite den Grund
        <p className="small muted">Gebucht: Positionen ändern geht vor dem Buchen. Ein gebuchter Beleg lässt sich stornieren und die Kopie danach ändern.</p>
      )}
      {/* Der Knopf steht in der Liste: So fluchtet er mit der Spalte Kategorie, ob mit Griff oder ohne */}
      <PositionBlattKontext.Provider value={blatt}>
        <PositionsListe f={f} data={data} offen={offen} oeffnen={setOffen}>
          {!readOnly && (
            <div className="positionen-hinzufuegen">
              {/* Bei der Höchstzahl steht die Grenze an der Stelle des Knopfs (DESIGN.md, Gesperrte Knöpfe) */}
              {anzahlPositionen < MAX_BELEG_POSITIONEN ? (
                <button
                  type="button"
                  className="btn btn-dashed positionen-neu"
                  onClick={() => positionHinzufuegen(f, blatt)}
                  aria-describedby={nurEineKategorie(f) ? "nur-eine-kategorie" : undefined}
                >
                  <Icon name="plus" size={16} />
                  Position hinzufügen
                </button>
              ) : (
                <p id="positionen-grenze" className="small muted" style={{ margin: 0 }}>
                  Höchstens {MAX_BELEG_POSITIONEN} Positionen.
                </p>
              )}
              <span className="small muted">
                {nurEineKategorie(f) && (
                  <span id="nur-eine-kategorie">Mit {nurEineKategorie(f)} bucht Haben alle Positionen auf eine Kategorie; mehrere gehen noch nicht. </span>
                )}
                Gutschriften mit Minus eingeben.
              </span>
            </div>
          )}
        </PositionsListe>
        {category === "anlage" && <AnlageFelder f={f} data={data} />}
        <BelegSummen f={f} data={data} blatt={blatt} />
      </PositionBlattKontext.Provider>
    </fieldset>
  );
}

/** Innergemeinschaftlicher Erwerb und Fremdwährung buchen mit einer Kategorie (splitBookingIssues); null, wenn mehrere gehen */
const nurEineKategorie = (f: DocumentFormState): string | null =>
  f.reverseCharge === "ig_erwerb" ? "innergemeinschaftlichem Erwerb" : f.foreign ? "Fremdwährung" : null;

/** Ein Privatanteil gehört zum Block der Position davor */
const anteilFolgt = (list: PositionState[], i: number) => istAnteil(list[i]!);

function PositionsListe({
  f,
  data,
  offen,
  oeffnen,
  children,
}: {
  f: DocumentFormState;
  data: Detail;
  offen: number | null;
  oeffnen: (key: number | null) => void;
  children: ReactNode;
}) {
  const { positionen, setPositionen, setDirty } = f;
  const list = useSortableList({
    items: positionen,
    keyOf: (p) => p.key,
    setItems: (update) => {
      setPositionen(update);
      setDirty(true);
    },
    continuesBlock: anteilFolgt,
    ansageNach: verschobenAnsage,
  });
  const handy = useHandy();
  const nummern = positionsNummern(positionen);
  // Am Handy öffnet eine Position ihr Blatt, solange sich etwas ändern lässt; gebucht und während der Auslesung nur die Übersicht
  const bearbeitbar = !f.readOnly && !f.running;
  // Verschieben erst ab zwei Positionen; ein Anteil zählt nicht mit
  const mitGriff = list.blocks.length > 1 && !f.readOnly && (!handy || bearbeitbar);
  // Spalte Kostenstelle nur, wenn die Firma welche angelegt hat oder eine Position noch eine archivierte trägt (#313)
  const mitKost = kost1Auswahl(data.kostenstellen, "").length > 0 || positionen.some((p) => p.kost1Id !== "");
  const klassen = (...weitere: (string | false)[]) => ["positionen", ...weitere, mitKost && "mit-kost"].filter(Boolean).join(" ");
  if (handy) {
    const start = offen === null ? -1 : positionen.findIndex((p) => p.key === offen && !istAnteil(p));
    const block = start < 0 ? null : list.blocks.find((b) => b.start === start);
    return (
      <>
        <div className={klassen("positionen-handy", mitGriff && "mit-griff")}>
          <SortableList list={list}>
            {list.blocks.map((b) => {
              const p = positionen[b.start]!;
              const nummer = nummern.get(p.key)!;
              return (
                <SortableBlock key={b.id} list={list} block={b}>
                  {(griff) => (
                    <PositionKnopf
                      f={f}
                      data={data}
                      p={p}
                      nummer={nummer}
                      betragKopf={betragKopf(f)}
                      // Am Handy nur das Menü des Griffs: Ziehen stieße sich mit dem Rollen der Seite
                      griff={mitGriff ? <PositionGriff list={list} block={b} griff={{ ref: griff.ref }} name={`Position ${nummer}`} /> : null}
                      oeffnen={bearbeitbar ? () => oeffnen(p.key) : null}
                    />
                  )}
                </SortableBlock>
              );
            })}
          </SortableList>
          {children}
        </div>
        {block && offen !== null && (
          <PositionBlatt key={offen} nummer={nummern.get(offen)!} positionKey={offen} schliessen={() => oeffnen(null)}>
            <div className={klassen()}>
              <BlockZeilen f={f} data={data} zeilen={positionen.slice(block.start, block.start + block.length)} mitKost={mitKost} griff={null} />
            </div>
          </PositionBlatt>
        )}
      </>
    );
  }
  return (
    <div className={klassen(mitGriff && "mit-griff")}>
      <div className="position-row head" aria-hidden="true">
        <div className="position-griff" />
        <div className="position-kategorie">Kategorie</div>
        <div className="position-text">Beschreibung</div>
        {mitKost && <div className="position-kost">Kostenstelle</div>}
        <div className="position-betrag num">{betragKopf(f)}</div>
        <div className="position-satz">Satz</div>
        <div className="position-aktionen" />
      </div>
      <SortableList list={list}>
        {list.blocks.map((block) => (
          <SortableBlock key={block.id} list={list} block={block}>
            {(griff) => (
              <BlockZeilen
                f={f}
                data={data}
                zeilen={positionen.slice(block.start, block.start + block.length)}
                mitKost={mitKost}
                griff={
                  mitGriff ? <PositionGriff list={list} block={block} griff={griff} name={`Position ${nummern.get(positionen[block.start]!.key)}`} /> : null
                }
              />
            )}
          </SortableBlock>
        ))}
      </SortableList>
      {children}
    </div>
  );
}

/** Die Zeilen eines Blocks: die Position und ihr Privatanteil; in der Liste und am Handy im Blatt */
function BlockZeilen({ f, data, zeilen, mitKost, griff }: { f: DocumentFormState; data: Detail; zeilen: PositionState[]; mitKost: boolean; griff: ReactNode }) {
  const blatt = usePositionBlatt();
  const nummern = positionsNummern(f.positionen);
  return zeilen.map((p) => {
    const nummer = nummern.get(p.key)!;
    return istAnteil(p) && p.flaeche ? (
      <FlaecheZeile key={p.key} f={f} p={p} nummer={nummer} entfernen={() => entfernenUndFokus(f, blatt, (x) => x.key === p.key)} />
    ) : istAnteil(p) ? (
      <AnteilZeile key={p.key} f={f} p={p} nummer={nummer} entfernen={() => entfernenUndFokus(f, blatt, (x) => x.key === p.key)} />
    ) : (
      <PositionsZeile key={p.key} f={f} data={data} p={p} nummer={nummer} mitKost={mitKost} griff={griff} />
    );
  });
}

/** Meldungen einer Zelle unter der Zeile, je mit eigener ID für aria-describedby */
function zelle(f: DocumentFormState, key: number, feld: "kategorie" | "betrag" | "satz") {
  const id = `position-${feld}-${key}`;
  const meldung = f.error(id);
  return { id, meldung, attribute: meldung ? { "aria-invalid": true as const, "aria-describedby": `${id}-fehler` } : {} };
}

function PositionsZeile({
  f,
  data,
  p,
  nummer,
  mitKost,
  griff,
}: {
  f: DocumentFormState;
  data: Detail;
  p: PositionState;
  nummer: number;
  mitKost: boolean;
  griff: ReactNode;
}) {
  const { updatePosition, positionen, basis, reverseCharge, foreign, currencyCode } = f;
  const kategorie = zelle(f, p.key, "kategorie");
  const betrag = zelle(f, p.key, "betrag");
  const satz = zelle(f, p.key, "satz");
  // Höchstens ein eigener Satz je Beleg (#696): Trägt eine andere Position schon einen, steht er zur Wahl, ein neuer nicht
  const eigeneSaetze = [...new Set(positionen.filter((x) => x.key !== p.key && isCustomRate(x.taxRate, taxRateDate(f))).map((x) => x.taxRate))];
  const betragName = `${reverseCharge || basis === "netto" ? "Netto" : "Brutto"} Position ${nummer}${foreign ? ` in ${currencyCode}` : " in Euro"}`;
  return (
    <>
      <div className="position-row" data-position={p.key} data-fund={`position-${nummer}`}>
        <div className="position-griff">{griff}</div>
        <div className="position-kategorie">
          <ZellenName>Kategorie</ZellenName>
          <CategoryCombobox
            id={kategorie.id}
            label={`Kategorie Position ${nummer}`}
            aria-describedby={kategorie.meldung ? `${kategorie.id}-fehler` : undefined}
            aria-invalid={kategorie.meldung ? true : undefined}
            // Eigene Konten (#270) stehen als Einträge unter ihrer Kategorie; eins zu wählen setzt beide
            categories={kategorienMitKonten(data.entnahme ? [...data.categories, data.entnahme] : data.categories, data.ownAccounts, p.ownAccountId)}
            sortieren={false}
            gruppe={gruppeMitKonten(data.categories, data.ownAccounts)}
            value={wahlWert(p.category, p.ownAccountId)}
            onChoose={(next) => {
              const { category, ownAccountId } = ausWahl(next, data.ownAccounts);
              updatePosition(p.key, {
                category: category as PositionState["category"],
                ownAccountId,
                // Einfuhrumsatzsteuer ist kein Aufwand, eine Entnahme keiner des Betriebs: ohne Kostenstelle (#313)
                ...(ohneKostenstelle(category) ? { kost1Id: "", kost2Id: "" } : {}),
                // Eine neu gewählte Kategorie mit Vorgabe der Firmendaten schlägt den Privatanteil vor (#2274), still gesetzt wird er nicht
                vorschlag: category !== p.category ? vorgabe(data, category) !== null : p.vorschlag,
              });
            }}
          />
        </div>
        <div className="position-text">
          <ZellenName>Beschreibung</ZellenName>
          <div className="position-text-feld">
            <FundMarke feld={`position-${nummer}`} />
            <input
              className="zeilen-feld"
              name={`beschreibung-${p.key}`}
              autoComplete="off"
              aria-label={`Beschreibung Position ${nummer}`}
              value={p.description}
              maxLength={200}
              placeholder="Beschreibung (optional)"
              onChange={(e) => updatePosition(p.key, { description: e.target.value })}
            />
          </div>
        </div>
        {mitKost && <KostenstelleZelle f={f} data={data} p={p} nummer={nummer} />}
        <div className="position-betrag">
          <ZellenName>{betragKopf(f)}</ZellenName>
          <input
            id={betrag.id}
            className="zeilen-feld num"
            inputMode="decimal"
            autoComplete="off"
            aria-label={betragName}
            value={p.betrag}
            placeholder="0,00"
            onChange={(e) => updatePosition(p.key, { betrag: e.target.value })}
            {...betrag.attribute}
          />
        </div>
        <TaxRateField
          // Sichtbar nur in der schmalen Karte, dort ohne Nummer; vorgelesen „Satz Position 2“
          label={
            <>
              Satz<span className="visually-hidden"> Position {nummer}</span>
            </>
          }
          className="position-satz"
          value={p.taxRate}
          date={taxRateDate(f)}
          onChange={(taxRate) => updatePosition(p.key, { taxRate })}
          error={satz.meldung}
          withoutZero={Boolean(reverseCharge)}
          allowCustom={!reverseCharge && !foreign && eigeneSaetze.length === 0}
          extra={eigeneSaetze}
        />
        <PositionAktionen f={f} data={data} p={p} nummer={nummer} />
      </div>
      {p.category === PRIVATENTNAHME && (
        <p className="small muted position-hinweis">Privat: keine Betriebsausgabe, keine Vorsteuer. Gebucht wird brutto als Entnahme.</p>
      )}
      <PrivatVorschlag f={f} data={data} p={p} />
      {(kategorie.meldung || betrag.meldung) && (
        <div className="position-meldungen">
          {[kategorie, betrag].map(
            (z) =>
              z.meldung && (
                <span key={z.id} id={`${z.id}-fehler`} className="field-error">
                  {z.meldung}
                </span>
              ),
          )}
        </div>
      )}
    </>
  );
}
