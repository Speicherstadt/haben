import { formatDecimal, formatEuro, GEWINNANTEIL_MAX, GEWINNANTEIL_NAME_MAX, GEWINNANTEILE_MAX, parseEuro, type Cents, type Gewinnanteil } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useRef, useState } from "react";
import type { RuecklageSpeichern } from "../lib/use-ruecklage-speichern.ts";
import { type FieldErrors, useSubmitCheck } from "../lib/use-submit-check.ts";
import { saveGewinnanteile } from "../server/functions/liquiditaet.ts";
import type { SteuerRuecklageBericht } from "../server/modules/liquiditaet/index.ts";
import { Accordion } from "./Accordion.tsx";
import { AddButton } from "./AddButton.tsx";
import { Field } from "./Field.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { RemoveButton } from "./LineHeader.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Schätzung aus einem früheren Jahr: Sie zählt weiter, bis der Inhaber sie bestätigt oder ändert; sonst null */
export function gewinnanteileZuPruefen({ jahr, gewinnanteile }: Pick<SteuerRuecklageBericht, "jahr" | "gewinnanteile">): string | null {
  return gewinnanteile && gewinnanteile.jahr < jahr ? `Schätzung aus ${gewinnanteile.jahr}, bitte prüfen` : null;
}

interface Zeile {
  key: string;
  bezeichnung: string;
  betrag: string;
}

const zeilenAus = (anteile: readonly Gewinnanteil[]): Zeile[] =>
  anteile.map(({ bezeichnung, betrag }, i) => ({ key: `alt-${i}`, bezeichnung, betrag: formatDecimal(betrag) }));

function betragFehler(betrag: Cents | null): string | null {
  if (betrag === null) return "Trag einen Betrag ein, etwa 12.000, einen Verlust mit Minus davor.";
  // Dieselbe Grenze wie die Server-Funktion, damit die Meldung am Feld steht
  return Math.abs(betrag) > GEWINNANTEIL_MAX ? `Höchstens ${formatEuro(GEWINNANTEIL_MAX)}.` : null;
}

/** Was gespeichert wird, dazu je Feld der Fehler */
export function gewinnanteileEingabe(zeilen: readonly Zeile[]): { anteile: Gewinnanteil[]; fehler: FieldErrors<string> } {
  const gelesen = zeilen.map((z) => ({ key: z.key, bezeichnung: z.bezeichnung.trim(), betrag: parseEuro(z.betrag) }));
  return {
    anteile: gelesen.map(({ bezeichnung, betrag }) => ({ bezeichnung, betrag: betrag ?? 0 })),
    fehler: Object.fromEntries(
      gelesen.flatMap(({ key, bezeichnung, betrag }) => [
        [`bezeichnung-${key}`, bezeichnung ? null : "Trag die Gesellschaft ein, etwa „Atelier Nord GbR“."],
        [`betrag-${key}`, betragFehler(betrag)],
      ]),
    ),
  };
}

function kurz({ jahr, gewinnanteile }: SteuerRuecklageBericht): string {
  if (!gewinnanteile) return "nichts eingetragen";
  return gewinnanteileZuPruefen({ jahr, gewinnanteile }) ?? `${formatEuro(gewinnanteile.imJahr)} im Jahr, geschätzt`;
}

/** Geschätzte Gewinnanteile aus Gesellschaften (#4219), eingeklappt unter dem Prozentsatz; offen, solange eine Schätzung zu prüfen ist */
export function GewinnanteileAbschnitt({ bericht, speicher }: { bericht: SteuerRuecklageBericht; speicher: RuecklageSpeichern }) {
  const [offen, setOffen] = useState(gewinnanteileZuPruefen(bericht) !== null);
  return (
    <Accordion inKarte>
      <EinklappAbschnitt id="liq-gewinnanteile" titel="Gewinnanteile aus Gesellschaften" kurz={kurz(bericht)} offen={offen} onOffen={setOffen}>
        <GewinnanteileForm bericht={bericht} speicher={speicher} />
      </EinklappAbschnitt>
    </Accordion>
  );
}

function GewinnanteileForm({ bericht, speicher }: { bericht: SteuerRuecklageBericht; speicher: RuecklageSpeichern }) {
  const { jahr, gewinnanteile } = bericht;
  const save = useServerFn(saveGewinnanteile);
  const [zeilen, setZeilen] = useState(() => zeilenAus(gewinnanteile?.zeilen ?? []));
  // Bleibt auch ohne Zeile stehen, sonst ließe sich das Entfernen der letzten nicht speichern
  const [mitKnopf, setMitKnopf] = useState(zeilen.length > 0);
  const naechste = useRef(0);
  const { anteile, fehler } = gewinnanteileEingabe(zeilen);
  const { form, error, check } = useSubmitCheck(fehler);
  // Ohne Zeile gibt es nichts zu übernehmen: Dann entfernt das Speichern die Schätzung
  const zuPruefen = gewinnanteileZuPruefen(bericht) !== null && zeilen.length > 0;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    await speicher.speichern(
      () => save({ data: { jahr, zeilen: anteile } }),
      anteile.length === 0 ? "Keine Gewinnanteile eingetragen." : `Gewinnanteile für ${jahr} gespeichert.`,
    );
  }

  return (
    <form ref={form} className="stack" style={{ gap: 12 }} onSubmit={(e) => void onSubmit(e)} noValidate>
      <p className="small muted" style={{ margin: 0, maxWidth: 760 }}>
        Bist du an einer GbR, OHG oder KG beteiligt, versteuerst du deinen Anteil an ihrem Gewinn selbst, auch wenn sie nichts auszahlt. Trag ihn geschätzt für
        das ganze Jahr ein, einen Verlust mit Minus davor. Die Karte zählt ihn anteilig bis heute mit.
      </p>
      {zuPruefen && (
        <p className="small" style={{ margin: 0 }}>
          Mit „Für {jahr} übernehmen“ bestätigst du die Schätzung, auch mit geänderten Beträgen.
        </p>
      )}
      <Zeilen jahr={jahr} zeilen={zeilen} setZeilen={setZeilen} error={error} />
      {zeilen.length < GEWINNANTEILE_MAX ? (
        <AddButton
          flush
          onClick={() => {
            setZeilen([...zeilen, { key: `neu-${naechste.current++}`, bezeichnung: "", betrag: "" }]);
            setMitKnopf(true);
          }}
          fokus={() => document.querySelector<HTMLElement>(".liq-gewinnanteile > :last-child input")}
        >
          Gewinnanteil hinzufügen
        </AddButton>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Höchstens {GEWINNANTEILE_MAX} Gewinnanteile.
        </p>
      )}
      {mitKnopf && (
        <div className="actions">
          <button type="submit" className="btn" disabled={speicher.busy}>
            {zuPruefen ? `Für ${jahr} übernehmen` : "Gewinnanteile speichern"}
          </button>
        </div>
      )}
      <NoticeBanner notice={speicher.notice} />
    </form>
  );
}

function Zeilen(props: { jahr: number; zeilen: Zeile[]; setZeilen: (zeilen: Zeile[]) => void; error: (key: string) => string | undefined }) {
  const { jahr, zeilen, setZeilen, error } = props;
  const liste = useRef<HTMLDivElement>(null);
  const aendern = (key: string, neu: Partial<Zeile>) => setZeilen(zeilen.map((z) => (z.key === key ? { ...z, ...neu } : z)));
  /** Nach dem Entfernen: der Mülleimer der Zeile, die nachrückt, sonst der letzten; ohne Zeile „Gewinnanteil hinzufügen“ */
  const fokusAn = (i: number) => {
    const knoepfe = [...(liste.current?.querySelectorAll<HTMLElement>(".btn-danger") ?? [])];
    return knoepfe[Math.min(i, knoepfe.length - 1)] ?? liste.current?.parentElement?.querySelector<HTMLElement>(".line-add button");
  };
  return (
    <div className="stack liq-gewinnanteile" ref={liste}>
      {zeilen.map(({ key, bezeichnung, betrag }, i) => (
        <fieldset key={key}>
          <legend className="visually-hidden">Gewinnanteil {i + 1}</legend>
          <Field label="Bezeichnung" error={error(`bezeichnung-${key}`)}>
            {(control) => (
              <input
                {...control}
                required
                maxLength={GEWINNANTEIL_NAME_MAX}
                autoComplete="off"
                value={bezeichnung}
                onChange={(e) => aendern(key, { bezeichnung: e.target.value })}
              />
            )}
          </Field>
          <Field label={`Anteil im ganzen Jahr ${jahr} (€)`} error={error(`betrag-${key}`)}>
            {(control) => (
              // Kein inputMode="decimal": Dessen Tastatur hat auf dem iPhone kein Minus, und ein Verlust steht mit Minus
              <input {...control} required className="num" autoComplete="off" value={betrag} onChange={(e) => aendern(key, { betrag: e.target.value })} />
            )}
          </Field>
          <RemoveButton
            name={`Gewinnanteil ${i + 1} entfernen`}
            tip="Gewinnanteil entfernen"
            onClick={() => setZeilen(zeilen.filter((z) => z.key !== key))}
            danach={() => fokusAn(i)}
          />
        </fieldset>
      ))}
    </div>
  );
}
