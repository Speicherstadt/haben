import { BUNDESLAENDER, type Bundesland } from "@haben/core";
import { useEffect, useRef, useState } from "react";
import { errorMessage, fehlerFelder } from "../lib/format.ts";
import { Field } from "./Field.tsx";
import { Select } from "./Select.tsx";

/** Steuerdaten eines Betriebs für die Anlage EÜR (#484): alle Felder optional, ohne Angabe gelten die Firmendaten */
export interface BetriebSteuerWerte {
  steuernummer: string;
  bundesland: Bundesland | null;
  wIdnr: string;
}

const FELDER = ["steuernummer", "bundesland", "wIdnr"] as const;
type SteuerFeld = (typeof FELDER)[number];

export const steuerWerteAus = (
  betrieb: { steuernummer: string | null; bundesland: Bundesland | null; wIdnr: string | null },
  firmaLand: Bundesland | null,
): BetriebSteuerWerte => ({
  steuernummer: betrieb.steuernummer ?? "",
  bundesland: betrieb.bundesland ?? firmaLand,
  wIdnr: betrieb.wIdnr ?? "",
});

/** Was der Server speichert: eine leere Steuernummer entfernt sie samt Bundesland */
export const steuerWerteSenden = (werte: BetriebSteuerWerte) => ({
  steuernummer: werte.steuernummer.trim() || null,
  bundesland: werte.steuernummer.trim() ? werte.bundesland : null,
  wIdnr: werte.wIdnr.trim() || null,
});

const bundeslandOptionen = [{ value: "", label: "Bitte wählen" }, ...Object.entries(BUNDESLAENDER).map(([value, label]) => ({ value, label }))];
const bundeslandLesen = (value: string): Bundesland | null => (Object.keys(BUNDESLAENDER) as Bundesland[]).find((key) => key === value) ?? null;

/**
 * Antworten des Servers, die Steuernummer, Bundesland oder W-IdNr nennen, stehen am Feld (DESIGN.md, Felder). `versuche` gibt
 * jeden anderen Fehler weiter und `false` zurück, wenn die Arbeit selbst `false` meldet (etwa ein doppelter Name am Namensfeld).
 */
export function useSteuerFehler() {
  const [fehler, setFehler] = useState<Partial<Record<SteuerFeld, string>>>({});
  async function versuche(work: () => Promise<unknown>): Promise<boolean> {
    setFehler({});
    try {
      return (await work()) !== false;
    } catch (error) {
      const felder = fehlerFelder(error).filter((feld): feld is SteuerFeld => (FELDER as readonly string[]).includes(feld));
      if (felder.length === 0) throw error;
      setFehler(Object.fromEntries(felder.map((feld) => [feld, errorMessage(error)])));
      return false;
    }
  }
  return { fehler, versuche, zuruecksetzen: (feld: SteuerFeld) => setFehler((alt) => ({ ...alt, [feld]: undefined })) };
}

export function BetriebSteuerdaten({
  werte,
  onChange,
  fehler,
  zuruecksetzen,
  busy,
  betrieb,
}: {
  werte: BetriebSteuerWerte;
  onChange: (werte: BetriebSteuerWerte) => void;
  fehler: Partial<Record<SteuerFeld, string>>;
  zuruecksetzen: (feld: SteuerFeld) => void;
  busy: boolean;
  /** Name des Betriebs für den zugänglichen Namen der Felder im Bearbeiten-Formular; beim Anlegen leer */
  betrieb?: string;
}) {
  // Das erste Feld mit Fehler bekommt den Fokus, sobald die Aktion durch ist (DESIGN.md, Felder)
  const huelle = useRef<HTMLDivElement | null>(null);
  const [fokus, setFokus] = useState(false);
  useEffect(() => {
    if (FELDER.some((feld) => fehler[feld])) setFokus(true);
  }, [fehler]);
  useEffect(() => {
    if (busy || !fokus) return;
    huelle.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    setFokus(false);
  }, [busy, fokus]);
  const von = betrieb ? ` von ${betrieb}` : "";
  return (
    <div ref={huelle} className="stack">
      <div className="form-row cols-2">
        <Field
          label={`Steuernummer${von}`}
          error={fehler.steuernummer}
          hint="Nur, wenn der Betrieb eine eigene hat; sonst gilt die der Firma. Wie im Bescheid, mit Bundesland."
          announceError
        >
          {(control) => (
            <input
              {...control}
              value={werte.steuernummer}
              maxLength={20}
              inputMode="numeric"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              onChange={(e) => {
                onChange({ ...werte, steuernummer: e.target.value });
                zuruecksetzen("steuernummer");
              }}
            />
          )}
        </Field>
        <Field label={`Bundesland der Steuernummer${von}`} error={fehler.bundesland} announceError>
          {(control) => (
            <Select
              {...control}
              value={werte.bundesland ?? ""}
              onChange={(value) => {
                onChange({ ...werte, bundesland: bundeslandLesen(value) });
                zuruecksetzen("bundesland");
              }}
              options={bundeslandOptionen}
              disabled={busy}
            />
          )}
        </Field>
      </div>
      <Field
        label={`W-IdNr${von}`}
        error={fehler.wIdnr}
        hint="Wirtschafts-Identifikationsnummer mit Unterscheidungsmerkmal, etwa DE123456789-00001; nur, wenn sie bekannt ist."
        announceError
      >
        {(control) => (
          <input
            {...control}
            value={werte.wIdnr}
            maxLength={17}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            onChange={(e) => {
              onChange({ ...werte, wIdnr: e.target.value });
              zuruecksetzen("wIdnr");
            }}
          />
        )}
      </Field>
    </div>
  );
}
