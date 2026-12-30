import { type CarDrive, dienstwagenSachbezug, formatEuro, type LohnDienstwagen } from "@haben/core";
import { useRef } from "react";
import { DRIVE_OPTIONS } from "./AssetFormTeile.tsx";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { Abschnitt, type AbschnittProps } from "./MitarbeiterAbschnitte.tsx";
import { neuerDienstwagen } from "./mitarbeiter-pruefung.ts";
import { Select } from "./Select.tsx";

/*
 * Dienstwagen im Mitarbeiterformular (#2293): die Angaben für den Sachbezug nach der Listenpreismethode (§ 8 Abs. 2
 * Sätze 2 und 3 EStG). Abgerechnet wird er nur beim Gesellschafter-Geschäftsführer und nur für Verbrenner (`lohnabrechnung`
 * in @haben/core); was Haben nicht rechnet, lässt sich speichern, und der Hinweis sagt, dass dann keine Abrechnung entsteht.
 */

/** Je Monat, sobald Listenpreis, Entfernung und Zeitraum stimmen; angesagt wird nur der gerechnete Satz */
function Vorschau({ d }: { d: LohnDienstwagen }) {
  const { privat, fahrten } = dienstwagenSachbezug(d);
  return (
    <p className="small muted" style={{ margin: 0 }}>
      <span aria-live="polite">
        {"Sachbezug je Monat: "}
        <span className="amount">{formatEuro(privat)}</span>
        {" für private Fahrten"}
        {fahrten > 0 && (
          <>
            {" und "}
            <span className="amount">{formatEuro(fahrten)}</span>
            {" für die Fahrten zur ersten Tätigkeitsstätte"}
          </>
        )}
        .
      </span>{" "}
      Er zählt zum Brutto, wird versteuert und nicht ausgezahlt.
    </p>
  );
}

/** `gelesen`: der Dienstwagen mit den Zahlen aus den Textfeldern, null solange eine seiner Angaben nicht stimmt */
export function MitarbeiterDienstwagen({ w, set, text, error, gelesen }: AbschnittProps & { gelesen: LohnDienstwagen | null }) {
  const d = w.dienstwagen;
  // Wer das Kästchen ab- und wieder ankreuzt, bekommt Antrieb und Zeitraum von vorher zurück
  const abgewaehlt = useRef<LohnDienstwagen | null>(null);
  const aendern = (teil: Partial<LohnDienstwagen>) => d && set("dienstwagen", { ...d, ...teil });
  const gerechnet = d?.antrieb === "verbrenner" && w.art === "ggf";
  return (
    <Abschnitt titel="Dienstwagen">
      <label className="checkbox">
        <input
          type="checkbox"
          checked={d !== null}
          onChange={(e) => {
            if (!e.target.checked) abgewaehlt.current = d;
            set("dienstwagen", e.target.checked ? (abgewaehlt.current ?? neuerDienstwagen()) : null);
          }}
        />
        Dienstwagen, auch für private Fahrten
      </label>
      {d && (
        <>
          {w.art !== "ggf" && (
            <div className="banner banner-info" role="note">
              Einen Dienstwagen im Minijob rechnet Haben nicht ab. Solange er eingetragen ist, entsteht für diese Monate keine Abrechnung.
            </div>
          )}
          <div className="form-row cols-2">
            <Field
              label="Bruttolistenpreis in Euro"
              hint="Inländischer Listenpreis bei Erstzulassung inklusive Sonderausstattung und Umsatzsteuer, nicht der Kaufpreis."
              error={error("dienstwagenListenpreis")}
            >
              {(control) => <input {...control} {...text("dienstwagenListenpreis")} inputMode="decimal" placeholder="0,00" required />}
            </Field>
            <Field
              label="Antrieb"
              hint={
                d.antrieb === "verbrenner"
                  ? undefined
                  : "Für Elektro- und Plug-in-Hybridfahrzeuge rechnet Haben den Sachbezug noch nicht. Solange dieser Antrieb eingetragen ist, entsteht für diese Monate keine Abrechnung."
              }
              announceHint
            >
              {(control) => <Select {...control} value={d.antrieb} options={DRIVE_OPTIONS} onChange={(antrieb) => aendern({ antrieb: antrieb as CarDrive })} />}
            </Field>
            <Field
              label="Entfernung zur ersten Tätigkeitsstätte in km"
              hint="Einfache Strecke von der Wohnung, auf volle Kilometer abgerundet; 0 auch ohne erste Tätigkeitsstätte oder bei belegtem Nutzungsverbot."
              error={error("dienstwagenKm")}
            >
              {(control) => <input {...control} {...text("dienstwagenKm")} inputMode="numeric" />}
            </Field>
          </div>
          {/* Der Zeitraum steht in einer eigenen Zeile nebeneinander, wie Eintritt und Austritt */}
          <div className="form-row cols-2">
            <Field label="Überlassen ab" hint="Ein angefangener Monat zählt voll." error={error("dienstwagenAb")}>
              {(control) => <DatumFeld {...control} value={d.ab} onChange={(wert) => aendern({ ab: wert })} required />}
            </Field>
            <Field label="Überlassen bis (optional)" error={error("dienstwagenBis")}>
              {(control) => <DatumFeld {...control} value={d.bis ?? ""} onChange={(wert) => aendern({ bis: wert || null })} />}
            </Field>
          </div>
          {gerechnet && gelesen && gelesen.listenpreis > 0 && <Vorschau d={gelesen} />}
        </>
      )}
    </Abschnitt>
  );
}
