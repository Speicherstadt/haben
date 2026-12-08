import { isCustomRate, MAX_BELEG_POSITIONEN, PRIVATENTNAHME } from "@haben/core";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { CategoryCombobox } from "../../../components/CategoryCombobox.tsx";
import { FundMarke } from "../../../components/Fundstellen.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { ausWahl, gruppeMitKonten, kategorienMitKonten, wahlWert } from "../../../components/KategorieMitKonten.ts";
import { kost1Auswahl } from "../../../components/KostenstelleWahl.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "../../../components/MoreActionsMenu.tsx";
import { PositionGriff } from "../../../components/PositionGriff.tsx";
import { Segmented } from "../../../components/Segmented.tsx";
import { TaxRateField } from "../../../components/TaxRateField.tsx";
import { taxRateDate } from "../../../lib/tax-rate-field.ts";
import { SortableBlock, SortableList, useSortableList } from "../../../lib/use-sortable-list.tsx";
import { AnlageFelder } from "./-beleg-anlage.tsx";
import { BelegSummen } from "./-beleg-summen.tsx";
import { type Basis, istAnteil, neuePositionenWieVorige, type PositionState } from "./-beleg-positionen.ts";
import { abspaltenPunkt, AnteilZeile, PrivatVorschlag, vorgabe } from "./-beleg-davon-privat.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";
import { KategorieHinweis } from "./-beleg-kategorie-hinweis.tsx";
import { betragKopf, KostenstelleZelle, ohneKostenstelle, positionsNummern, verschobenAnsage, ZellenName } from "./-beleg-positionen-zellen.tsx";

/*
 * Karte „Positionen“ (#1975): je Zeile Kategorie, Beschreibung, Betrag und Satz, darunter die Summen gegen den Beleg.
 * Ein Privatanteil steht als Zeile unter seiner Position und wandert mit ihr. Verschieben am Griff oder über dessen Menü.
 */

const BASEN: { value: Basis; label: string; name: string }[] = [
  { value: "brutto", label: "Brutto", name: "Beträge brutto" },
  { value: "netto", label: "Netto", name: "Beträge netto" },
];

export function Positionen({ f, data }: { f: DocumentFormState; data: Detail }) {
  const { fieldsDisabled, reverseCharge, basis, chooseBasis, category, readOnly } = f;
  const anzahlPositionen = f.positionen.filter((p) => !istAnteil(p)).length;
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
      <PositionsListe f={f} data={data}>
        {!readOnly && (
          <div className="positionen-hinzufuegen">
            {/* Bei der Höchstzahl steht die Grenze an der Stelle des Knopfs (DESIGN.md, Gesperrte Knöpfe) */}
            {anzahlPositionen < MAX_BELEG_POSITIONEN ? (
              <button
                type="button"
                className="btn btn-dashed positionen-neu"
                onClick={() => positionHinzufuegen(f)}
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
      <BelegSummen f={f} data={data} />
    </fieldset>
  );
}

/** Innergemeinschaftlicher Erwerb und Fremdwährung buchen mit einer Kategorie (splitBookingIssues); null, wenn mehrere gehen */
const nurEineKategorie = (f: DocumentFormState): string | null =>
  f.reverseCharge === "ig_erwerb" ? "innergemeinschaftlichem Erwerb" : f.foreign ? "Fremdwährung" : null;

/** Neue Zeile mit Kategorie, Konto, Satz und Privatanteil der vorigen; der Fokus springt in ihr Kategoriefeld */
function positionHinzufuegen(f: DocumentFormState) {
  const zeilen = neuePositionenWieVorige(f.positionen, 1900);
  const neu = zeilen[0]!;
  flushSync(() => f.setPositionen((prev) => [...prev, ...zeilen]));
  f.setDirty(true);
  document.querySelector<HTMLInputElement>(`[data-position="${neu.key}"] .position-kategorie input`)?.focus();
}

/** Neue Position direkt unter einer (und ihrem Privatanteil), mit ihrer Kategorie, ihrem Konto, Satz und Privatanteil */
function positionDarunter(f: DocumentFormState, key: number) {
  const index = f.positionen.findIndex((x) => x.key === key);
  let ende = index + 1;
  while (ende < f.positionen.length && istAnteil(f.positionen[ende]!)) ende++;
  const zeilen = neuePositionenWieVorige(f.positionen.slice(0, ende), 1900);
  const neu = zeilen[0]!;
  flushSync(() => f.setPositionen((prev) => [...prev.slice(0, ende), ...zeilen, ...prev.slice(ende)]));
  f.setDirty(true);
  document.querySelector<HTMLInputElement>(`[data-position="${neu.key}"] .position-kategorie input`)?.focus();
}

/** Menüpunkt „Position darunter einfügen“, gesperrt ab MAX_BELEG_POSITIONEN mit Verweis auf den Hinweis */
function darunterPunkt(f: DocumentFormState, key: number, anzahl: number) {
  return {
    key: "darunter",
    label: "Position darunter einfügen",
    icon: "plus" as const,
    disabled: anzahl >= MAX_BELEG_POSITIONEN,
    beschreibung: anzahl >= MAX_BELEG_POSITIONEN ? "positionen-grenze" : undefined,
    onSelect: () => positionDarunter(f, key),
  };
}

/**
 * Nach dem Entfernen bleibt der Fokus in der Liste (WCAG 2.4.3): am Mülleimer der nächsten Position, sonst der vorigen;
 * steht nur noch eine da, in ihrer Kategorie; sonst an „Position hinzufügen“
 */
function entfernenUndFokus(f: DocumentFormState, weg: (p: PositionState) => boolean) {
  const vorher = f.positionen;
  const anteil = vorher.find((p) => weg(p) && p.parentKey !== null && !vorher.some((x) => x.key === p.parentKey && weg(x)));
  if (anteil) {
    // Nur die Unterzeile „davon privat“ geht: Der Fokus kommt auf das Menü ihrer Position, wo sie sich wieder abspalten lässt
    flushSync(() => f.setPositionen(vorher.filter((p) => !weg(p))));
    f.setDirty(true);
    document.querySelector<HTMLElement>(`[data-position="${anteil.parentKey}"] .position-aktionen [aria-haspopup]`)?.focus();
    return;
  }
  const index = vorher.findIndex(weg);
  const bleiben = vorher.filter((p) => !weg(p));
  const betrieblich = bleiben.filter((p) => !istAnteil(p));
  const ziel = betrieblich.find((p) => vorher.indexOf(p) > index) ?? betrieblich.findLast((p) => vorher.indexOf(p) < index);
  flushSync(() => f.removePositionen(weg));
  const zeile = ziel ? document.querySelector(`[data-position="${ziel.key}"]`) : null;
  const knopf =
    zeile?.querySelector<HTMLElement>(".position-aktionen .btn-danger") ??
    zeile?.querySelector<HTMLElement>(".position-kategorie input") ??
    document.querySelector<HTMLElement>(".positionen-neu");
  knopf?.focus();
}

/** Ein Privatanteil gehört zum Block der Position davor */
const anteilFolgt = (list: PositionState[], i: number) => istAnteil(list[i]!);

function PositionsListe({ f, data, children }: { f: DocumentFormState; data: Detail; children: ReactNode }) {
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
  const nummern = positionsNummern(positionen);
  // Verschieben erst ab zwei Positionen; ein Anteil zählt nicht mit
  const mitGriff = list.blocks.length > 1 && !f.readOnly;
  // Spalte Kostenstelle nur, wenn die Firma welche angelegt hat oder eine Position noch eine archivierte trägt (#313)
  const mitKost = kost1Auswahl(data.kostenstellen, "").length > 0 || positionen.some((p) => p.kost1Id !== "");
  return (
    <div className={["positionen", mitGriff && "mit-griff", mitKost && "mit-kost"].filter(Boolean).join(" ")}>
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
            {(griff) =>
              positionen.slice(block.start, block.start + block.length).map((p) => {
                const nummer = nummern.get(p.key)!;
                return istAnteil(p) ? (
                  <AnteilZeile key={p.key} f={f} p={p} nummer={nummer} entfernen={() => entfernenUndFokus(f, (x) => x.key === p.key)} />
                ) : (
                  <PositionsZeile
                    key={p.key}
                    f={f}
                    data={data}
                    p={p}
                    nummer={nummer}
                    mitKost={mitKost}
                    griff={mitGriff ? <PositionGriff list={list} block={block} griff={griff} name={`Position ${nummer}`} /> : null}
                  />
                );
              })
            }
          </SortableBlock>
        ))}
      </SortableList>
      {children}
    </div>
  );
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

/** Mülleimer (ab zwei Positionen) und ⋯ mit „Privatanteil abspalten“ und „Position darunter einfügen“ */
function PositionAktionen({ f, data, p, nummer }: { f: DocumentFormState; data: Detail; p: PositionState; nummer: number }) {
  const betrieblich = f.positionen.filter((x) => !istAnteil(x)).length;
  // Mit der Position geht ihr Privatanteil
  const entfernen = () => entfernenUndFokus(f, (x) => x.key === p.key || x.parentKey === p.key);
  return (
    <div className="position-aktionen">
      {betrieblich > 1 && !f.readOnly ? (
        <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Position ${nummer} entfernen`} onClick={entfernen}>
          <Icon name="trash" size={16} />
        </button>
      ) : (
        <span className="btn-icon" aria-hidden="true" />
      )}
      {!f.readOnly && (
        <MoreActionsMenu
          label={`Mehr zu Position ${nummer}`}
          ghost
          schwebend
          items={[abspaltenPunkt(f, data, p), darunterPunkt(f, p.key, betrieblich)].filter((item): item is ActionMenuItem => item !== null)}
        />
      )}
    </div>
  );
}
