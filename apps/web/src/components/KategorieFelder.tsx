import { AUFLADUNG, formatEuro, kategorieAnteil, kategorieArt, section4NeedsAncillary, type DirektKategorie, type KategorieAngabe } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { Field } from "./Field.tsx";
import { CategoryCombobox } from "./CategoryCombobox.tsx";
import { gruppeVon, kategorieRang } from "./KategorieGruppen.ts";
import { Select } from "./Select.tsx";

/** Steuerangaben eines direkt gebuchten Bankumsatzes, bei § 4 mit Leistungstag */
export interface KategorieWahl extends KategorieAngabe {
  serviceDate?: string | null;
}

export interface KategorieOptionen {
  kategorien: { value: DirektKategorie; label: string; art: "einnahme" | "ausgabe" }[];
  /** Stand heute; ob am Tag der Zahlung, prüft der Server */
  kleinunternehmer: boolean;
}

// Erlöse mit 19 % vorbelegt, als Kleinunternehmer ohne; nicht steuerbare Einnahme und Ausgaben immer ohne (#1131)
const steuersatzFuer = (options: KategorieOptionen, kategorie: DirektKategorie) => (kategorie === "erloese" && !options.kleinunternehmer ? 1900 : 0);

/** Vorbelegung nach Richtung: ein Eingang ist meist eine Einnahme, ein Ausgang eine Ausgabe */
export function kategorieWahlFuer(options: KategorieOptionen, amount: number): KategorieWahl {
  const kategorie = amount > 0 ? "erloese" : "sonstiges";
  return { kategorie, steuersatz: steuersatzFuer(options, kategorie) };
}

/**
 * Die Kategorien zur Auswahl: erst die Einnahmen, dann die Ausgaben in ihren Gruppen. Kleinunternehmer bekommen die nicht
 * steuerbare Einnahme nicht angeboten; eine schon gewählte (gelernter Vorschlag) bleibt sichtbar, sonst zeigte das Feld
 * „Erlöse“ (#1131). Den Stand am Tag der Zahlung prüft der Server.
 */
export function kategorieAngebot(options: KategorieOptionen, gewaehlt: DirektKategorie): { value: string; label: string }[] {
  const angeboten = options.kategorien.filter((k) => !(options.kleinunternehmer && k.value === "nichtSteuerbar" && gewaehlt !== "nichtSteuerbar"));
  const ausgaben = angeboten.filter((k) => k.art === "ausgabe").sort((a, b) => kategorieRang(a.value) - kategorieRang(b.value));
  return [...angeboten.filter((k) => k.art === "einnahme"), ...ausgaben];
}

/** Gruppe in der Auswahl: die Einnahmen für sich, die Ausgaben in ihren Gruppen */
const gruppeDirekt = (kategorie: string) => (kategorieArt(kategorie) === "einnahme" ? "Einnahmen" : gruppeVon(kategorie));

export function KategorieFelder({
  options,
  value,
  amount,
  buchungstag,
  befreiungFehler,
  leistungsdatumFehler,
  hilfsumsatzFehler,
  onChange,
}: {
  options: KategorieOptionen;
  value: KategorieWahl;
  /** Betrag mit Vorzeichen wie auf dem Konto, für die Aufteilung in Netto und Steuer; null ohne gültigen Betrag */
  amount: number | null;
  buchungstag?: string;
  befreiungFehler?: string;
  leistungsdatumFehler?: string;
  hilfsumsatzFehler?: string;
  onChange: (wahl: KategorieWahl) => void;
}) {
  const einnahme = options.kategorien.find((k) => k.value === value.kategorie)?.art === "einnahme";
  const nichtSteuerbar = value.kategorie === "nichtSteuerbar";
  const steuerfrei = value.kategorie === "steuerfrei";
  const anteil = amount !== null && einnahme && value.steuersatz !== 0 ? kategorieAnteil(value, amount) : null;
  // Auswahl und Hinweis nach dem gewählten Satz, nicht nach dem Stand von heute: Ein gelernter Vorschlag (#295) kann aus
  // einem Monat mit anderem Kleinunternehmer-Stand stammen; gebucht wird, was hier steht (Stand am Tag der Zahlung prüft der Server)
  const ohneSteuer = value.kategorie === "erloese" && value.steuersatz === 0;
  const mitAuswahl = value.kategorie === "erloese" && !(options.kleinunternehmer && ohneSteuer);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="form-row cols-2">
        <Field label="Kategorie">
          {(control) => (
            <CategoryCombobox
              {...control}
              categories={kategorieAngebot(options, value.kategorie)}
              gruppe={gruppeDirekt}
              sortieren={false}
              value={value.kategorie}
              onChoose={(wert) => {
                // Ein geleertes Feld lässt die bisherige Kategorie stehen: gebucht wird immer auf eine
                if (wert === "") return;
                const kategorie = wert as DirektKategorie;
                onChange({ kategorie, steuersatz: steuersatzFuer(options, kategorie) });
              }}
              required
            />
          )}
        </Field>
        {mitAuswahl && (
          <Field label="Steuersatz">
            {(control) => (
              <select {...control} value={value.steuersatz} onChange={(e) => onChange({ ...value, steuersatz: Number(e.target.value) })}>
                <option value={1900}>19 %</option>
                <option value={700}>7 %</option>
                {(options.kleinunternehmer || ohneSteuer) && <option value={0}>ohne (Kleinunternehmer)</option>}
              </select>
            )}
          </Field>
        )}
      </div>
      {steuerfrei && <SteuerfreieEinnahmeFelder {...{ value, buchungstag, befreiungFehler, leistungsdatumFehler, hilfsumsatzFehler, onChange }} />}
      <span className="small muted">
        {!einnahme ? (
          <>
            Gebucht brutto als Ausgabe, ohne Vorsteuer: Die gibt es nur mit Rechnung. Mit Rechnung den Beleg unter <Link to="/belege">Belege</Link> buchen.
          </>
        ) : nichtSteuerbar ? (
          "Gebucht als Einnahme ohne Umsatzsteuer, nicht in der Voranmeldung. Ob echter Schadenersatz vorliegt, entscheidest du bzw. deine Steuerberatung."
        ) : steuerfrei ? (
          "Bankbuchung und EÜR folgen der Zahlung. Für Kennzahl 48 zählt der Tag der Leistung."
        ) : ohneSteuer ? (
          "Als Kleinunternehmer ohne Umsatzsteuer (§ 19 UStG)."
        ) : (
          `Bank an Erlöse und Umsatzsteuer, fällig mit der Zahlung, bei Ist- wie bei Soll-Versteuerung${
            anteil ? `: ${formatEuro(Math.abs(anteil.base))} netto, ${formatEuro(Math.abs(anteil.tax))} Umsatzsteuer` : ""
          }.`
        )}
      </span>
    </div>
  );
}

function SteuerfreieEinnahmeFelder({
  value,
  buchungstag,
  befreiungFehler,
  leistungsdatumFehler,
  hilfsumsatzFehler,
  onChange,
}: Pick<Parameters<typeof KategorieFelder>[0], "value" | "buchungstag" | "befreiungFehler" | "leistungsdatumFehler" | "hilfsumsatzFehler" | "onChange">) {
  const provision = value.exemption ?? { number: "", letter: null };
  const brauchtHilfsumsatz = section4NeedsAncillary(provision);
  return (
    <>
      <div className="form-row cols-2">
        <Field label="Befreiungsvorschrift (§ 4 Nr.)" error={befreiungFehler} hint="Zum Beispiel Nummer 14, Buchstabe a für Heilbehandlung.">
          {(control) => (
            <input
              {...control}
              value={provision.number}
              maxLength={3}
              required
              onChange={(event) => onChange({ ...value, exemption: { ...provision, number: event.target.value.trim().toLowerCase() }, ancillary: null })}
            />
          )}
        </Field>
        <Field label="Buchstabe (falls vorhanden)">
          {(control) => (
            <input
              {...control}
              value={provision.letter ?? ""}
              maxLength={1}
              onChange={(event) =>
                onChange({ ...value, exemption: { ...provision, letter: event.target.value.trim().toLowerCase() || null }, ancillary: null })
              }
            />
          )}
        </Field>
      </div>
      <div className="form-row cols-2">
        <Field label="Leistungsdatum" error={leistungsdatumFehler}>
          {(control) => (
            <input
              {...control}
              type="date"
              max={buchungstag}
              value={value.serviceDate ?? ""}
              required
              onChange={(event) => onChange({ ...value, serviceDate: event.target.value || null })}
            />
          )}
        </Field>
        {brauchtHilfsumsatz && (
          <Field label="Hilfsumsatz (§ 19 Abs. 2 UStG)" error={hilfsumsatzFehler}>
            {(control) => (
              <Select
                {...control}
                value={value.ancillary == null ? null : value.ancillary ? "ja" : "nein"}
                required
                onChange={(angabe) => onChange({ ...value, ancillary: angabe === "ja" })}
                options={[
                  { value: "nein", label: "Nein" },
                  { value: "ja", label: "Ja" },
                ]}
              />
            )}
          </Field>
        )}
      </div>
    </>
  );
}

/**
 * Wahl einer Aufladung (#1356): Eine Aufladung ist eine Ausgabe ohne Steuersatz. Steht aus einem gelernten Vorschlag
 * (#295) noch eine Einnahme oder ein Steuersatz in der Wahl, gilt „Sonstiger Aufwand“ ohne Satz — Anzeige und Buchung
 * lesen beide hier.
 */
export function aufladungWahl(wahl: KategorieWahl): KategorieWahl {
  return { kategorie: kategorieArt(wahl.kategorie) === "ausgabe" ? wahl.kategorie : "sonstiges", steuersatz: 0 };
}

/** Eintrag im Zuordnungsdialog, direkt neben „Kategorie“ (#1356) */
export const AUFLADUNG_OPTION = { value: "aufladung", label: AUFLADUNG.text } as const;

/** Hinweis unter den Feldern einer Aufladung: warum kein Steuersatz und wann die Vorsteuer entsteht (#1356) */
const AUFLADUNG_HINWEIS =
  "Gebucht als Aufwand im Monat der Zahlung (§ 11 Abs. 2 EStG). Die Aufladung selbst trägt keine Umsatzsteuer (§ 3 Abs. 15 UStG, Mehrzweck-Gutschein); die Vorsteuer entsteht erst mit der Rechnung über die Leistung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 UStG).";

/**
 * Felder einer Aufladung eines Guthabens (#1356): dieselbe Kategorie wie bei „Direkt buchen“, aber nur Ausgaben. Einen
 * Steuersatz gibt es hier nicht: Die Aufladung selbst unterliegt nicht der Umsatzsteuer (§ 3 Abs. 15 UStG), die Vorsteuer
 * entsteht erst mit der Rechnung über die Leistung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 UStG).
 */
export function AufladungFelder({
  options,
  value,
  amount,
  onChange,
}: {
  options: KategorieOptionen;
  value: KategorieWahl;
  amount: number | null;
  onChange: (wahl: KategorieWahl) => void;
}) {
  const ausgaben = { ...options, kategorien: options.kategorien.filter((k) => k.art === "ausgabe") };
  return (
    <>
      <KategorieFelder options={ausgaben} value={aufladungWahl(value)} amount={amount} onChange={onChange} />
      <span className="small muted">{AUFLADUNG_HINWEIS}</span>
    </>
  );
}

/**
 * Felder einer Direktbuchung auf eine Kategorie (#1356): dieselben Felder für „Kategorie“ und „Aufladung“, nur die
 * Aufladung ohne Steuersatz. Eine Stelle, damit Dialog und Buchung dieselbe Wahl lesen.
 */
export function DirektKategorieFelder({ kind, ...felder }: Parameters<typeof KategorieFelder>[0] & { kind: "kategorie" | "aufladung" }) {
  return kind === "aufladung" ? <AufladungFelder {...felder} /> : <KategorieFelder {...felder} />;
}
