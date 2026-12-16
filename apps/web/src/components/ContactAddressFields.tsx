import { vatTerritory } from "@haben/core";
import { useEffect, useId, useRef, useState } from "react";
import { searchOptions } from "../lib/combobox.ts";
import { orteZuPlz } from "../lib/plz-orte.ts";
import { Combobox } from "./Combobox.tsx";
import { Field, type FieldControlProps } from "./Field.tsx";
import { LandCombobox } from "./LandCombobox.tsx";
import { VatTerritoryHint } from "./VatTerritoryHint.tsx";

/**
 * Anschrift mit unverbindlichem Sondergebiets-Hinweis, auch im Dialog für einen neuen Kontakt. Das Land ist eine Auswahl
 * (#914). PLZ und Land hält das Formular, um die PLZ je Land beim Speichern zu prüfen (useSubmitCheck); `plzFehler` ist
 * der Fehler, den es am Feld zeigt. Den Ort hält dieser Teil, über den Wechsel des Landes hinweg; `onOrt` meldet dem
 * Formular jeden neuen Ort, auch einen gewählten Vorschlag, den es über onInput nicht sieht (#2550). `autoComplete="off"`: Der Kontakt ist ein Dritter, der Browser füllte sonst die eigene Anschrift ein
 * (#2108); die Firmendaten behalten ihre Tokens.
 */
export function ContactAddressFields({
  initial,
  plz,
  onPlz,
  onOrt,
  land,
  onLand,
  plzFehler,
}: {
  initial: { adresszusatz?: string; strasse: string; ort: string };
  plz: string;
  onPlz: (plz: string) => void;
  onOrt: (ort: string) => void;
  land: string;
  onLand: (land: string) => void;
  plzFehler: string | undefined;
}) {
  const hintId = useId();
  const [ort, setOrt] = useState(initial.ort);
  const ortSetzen = (wert: string) => {
    setOrt(wert);
    onOrt(wert);
  };
  const describedBy = vatTerritory(land, plz) ? hintId : undefined;
  return (
    <section className="form-section" aria-labelledby="contact-address">
      <h2 id="contact-address">Anschrift</h2>
      <Field label="Adresszusatz" hint="Abteilung, c/o, Gebäude">
        {(control) => <input {...control} name="adresszusatz" defaultValue={initial.adresszusatz ?? ""} maxLength={100} autoComplete="off" />}
      </Field>
      <Field label="Straße und Hausnummer">{(control) => <input {...control} name="strasse" defaultValue={initial.strasse} autoComplete="off" />}</Field>
      <div className="form-row cols-address">
        <Field label="PLZ" describedBy={describedBy} error={plzFehler}>
          {(control) => (
            <input
              {...control}
              name="plz"
              value={plz}
              onChange={(event) => onPlz(event.target.value)}
              autoComplete="off"
              // Ziffernblock nur für deutsche PLZ; britische und niederländische haben Buchstaben
              inputMode={land === "DE" ? "numeric" : "text"}
            />
          )}
        </Field>
        <Field label="Ort">
          {(control) =>
            land === "DE" ? (
              <OrtCombobox {...control} plz={plz} value={ort} onOrt={ortSetzen} />
            ) : (
              <input {...control} name="ort" value={ort} onChange={(event) => ortSetzen(event.target.value)} autoComplete="off" />
            )
          }
        </Field>
        <Field label="Land" describedBy={describedBy}>
          {(control) => <LandCombobox {...control} name="land" value={land} onChoose={onLand} />}
        </Field>
      </div>
      <VatTerritoryHint id={hintId} country={land} postalCode={plz} />
    </section>
  );
}

/**
 * Ort mit Vorschlägen zur deutschen PLZ (#2393): freier Text bleibt gültig, gewählt wird nur ausdrücklich, über Pfeile
 * und Enter, Tab oder Klick. Ohne Netz: Die Vorschläge lesen die Liste `plz-orte-de.json` (GeoNames, CC BY 4.0), der
 * Browser ruft nichts nach außen auf.
 */
function OrtCombobox({ plz, value, onOrt, ...control }: FieldControlProps & { plz: string; value: string; onOrt: (ort: string) => void }) {
  const orte = useOrteZuPlz(plz);
  // Eine korrigierte PLZ schlägt ihre Orte vor, auch wenn im Feld noch der alte steht: Dann filtert die Liste nicht nach ihm
  const letztePlz = useRef(plz);
  const [alleOrte, setAlleOrte] = useState(false);
  useEffect(() => {
    if (letztePlz.current === plz) return;
    letztePlz.current = plz;
    setAlleOrte(true);
  }, [plz]);
  const waehlen = (ort: string) => {
    setAlleOrte(false);
    onOrt(ort);
  };
  return (
    <>
      <Combobox
        {...control}
        freeText
        commitOnTab
        // Die Orte sind nur Vorschläge: kein Pfeil wie bei der Auswahl „Land“, ein getippter Ort gilt ebenso
        className="combobox-no-arrow"
        value={value}
        onInput={(text) => {
          setAlleOrte(false);
          onOrt(text);
        }}
        search={() => searchOptions(orte, alleOrte ? "" : value, (ort) => [ort])}
        describe={(ort: string) => ({ key: ort, label: ort })}
        onPick={waehlen}
      />
      {/* Der getippte oder gewählte Ort, wie das Formular ihn aus FormData liest */}
      <input type="hidden" name="ort" value={value} />
    </>
  );
}

/** Die Orte zur PLZ, sobald die Liste geladen ist; bis dahin und für eine andere PLZ keine */
function useOrteZuPlz(plz: string): readonly string[] {
  const [gefunden, setGefunden] = useState<{ plz: string; orte: readonly string[] }>({ plz: "", orte: [] });
  useEffect(() => {
    let aktuell = true;
    void orteZuPlz(plz).then((orte) => {
      if (aktuell) setGefunden({ plz, orte });
    });
    return () => {
      aktuell = false;
    };
  }, [plz]);
  return gefunden.plz === plz ? gefunden.orte : [];
}
