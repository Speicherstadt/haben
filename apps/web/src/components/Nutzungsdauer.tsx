import { AFA_NR_COMPUTER, AFA_TABELLE, type AfaEintrag, ASSET_KINDS, ASSET_METHODS, type AssetKind } from "@haben/core";
import { type ReactNode, useRef, useState } from "react";
import { normalize, sameEntry, searchOptions, type SearchResult } from "../lib/combobox.ts";
import { parseUsefulLifeMonths } from "../lib/format.ts";
import { Combobox } from "./Combobox.tsx";
import { Field } from "./Field.tsx";

/**
 * Sucht nach Name, Stichwort oder Nummer. Ein genau getipptes Stichwort steht vorn: Bei „Auto“ kämen sonst
 * Autowaschanlagen und alle Automaten vor dem Pkw.
 */
export function afaSuche(query: string): SearchResult<AfaEintrag> {
  const genau = AFA_TABELLE.filter((e) => e.stichworte.some((wort) => sameEntry(wort, query)));
  const rest = AFA_TABELLE.filter((e) => !genau.includes(e));
  return searchOptions([...genau, ...rest], query, (e) => [e.name, ...e.stichworte, e.nr]);
}

/** Stichwörter, über die die Suche den Eintrag gefunden hat; sie stehen in der Liste neben den Jahren („Mobilfunkendgeräte“ zu „Handy“) */
export function passendeStichworte(eintrag: AfaEintrag, query: string): string[] {
  const woerter = normalize(query).split(/\s+/).filter(Boolean);
  return eintrag.stichworte.filter((wort) => woerter.some((w) => normalize(wort).includes(w)));
}

/**
 * Ob die Wahl die Nutzungsdauer gleich einträgt: nur in ein leeres Feld oder über einen Vorschlag, den der Art oder den der
 * vorigen Wahl. Jeder andere Wert ist selbst eingetragen oder gespeichert und bleibt stehen (#2162).
 */
export function uebernimmtSofort(years: string, kind: AssetKind, bisher: AfaEintrag | null): boolean {
  if (years.trim() === "") return true;
  const monate = parseUsefulLifeMonths(years);
  return monate !== null && [ASSET_KINDS[kind].usefulLifeYears, bisher?.jahre].some((jahre) => jahre && jahre * 12 === monate);
}

/**
 * „Nutzungsdauer in Jahren“ mit der Suche in der amtlichen AfA-Tabelle, in der Anlage und im Beleg gleich. Gespeichert wird
 * nur die Nutzungsdauer, der gewählte Eintrag nicht.
 */
export function Nutzungsdauer({
  kind,
  years,
  onYears,
  error,
  disabled = false,
}: {
  kind: AssetKind;
  years: string;
  onYears: (years: string) => void;
  error?: ReactNode;
  /** Gesperrt gibt es nichts vorzuschlagen, die Suche fehlt dann */
  disabled?: boolean;
}) {
  const feld = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [gewaehlt, setGewaehlt] = useState<AfaEintrag | null>(null);

  function waehle(eintrag: AfaEintrag) {
    setQuery(null);
    setGewaehlt(eintrag);
    if (uebernimmtSofort(years, kind, gewaehlt)) onYears(String(eintrag.jahre));
  }

  return (
    <>
      <Field label="Nutzungsdauer in Jahren" error={error}>
        {(control) => <input {...control} ref={feld} inputMode="decimal" value={years} onChange={(e) => onYears(e.target.value)} disabled={disabled} />}
      </Field>
      {!disabled && (
        <Field
          label="Eintrag in der AfA-Tabelle"
          style={{ gridColumn: "1 / -1" }}
          announceHint
          hint={
            gewaehlt && (
              <TabellenHinweis
                eintrag={gewaehlt}
                years={years}
                onUebernehmen={() => {
                  onYears(String(gewaehlt.jahre));
                  // Der Knopf verschwindet, weiter geht es am gefüllten Feld
                  feld.current?.focus();
                }}
              />
            )
          }
        >
          {(control) => (
            <Combobox
              {...control}
              commitOnTab
              value={query ?? gewaehlt?.name ?? ""}
              onInput={setQuery}
              search={() => afaSuche(query ?? "")}
              describe={(e) => ({
                key: e.nr,
                label: e.name,
                meta: [`${e.jahre} Jahre`, ...passendeStichworte(e, query ?? "")].join(" · "),
                selected: e.nr === gewaehlt?.nr,
              })}
              onPick={waehle}
              noHits="Nicht in der Tabelle. Trag die Nutzungsdauer selbst ein."
              placeholder="Suchen, z. B. Anhänger, Drucker"
              onBlur={() => {
                if (query?.trim() === "") setGewaehlt(null);
                setQuery(null);
              }}
            />
          )}
        </Field>
      )}
    </>
  );
}

/** Was die Tabelle sagt, mit „übernehmen“, solange im Feld etwas anderes steht */
function TabellenHinweis({ eintrag, years, onUebernehmen }: { eintrag: AfaEintrag; years: string; onUebernehmen: () => void }) {
  return (
    <>
      Laut AfA-Tabelle {eintrag.jahre} Jahre (Nr. {eintrag.nr})
      {parseUsefulLifeMonths(years) !== eintrag.jahre * 12 && (
        <>
          {", "}
          <button type="button" className="link-button" aria-label={`${eintrag.jahre} Jahre übernehmen`} onClick={onUebernehmen}>
            übernehmen
          </button>
        </>
      )}
      .{eintrag.nr === AFA_NR_COMPUTER && ` Computer und Zubehör darfst du auch in einem Jahr abschreiben: Abschreibung „${ASSET_METHODS.digital}“.`}
    </>
  );
}
