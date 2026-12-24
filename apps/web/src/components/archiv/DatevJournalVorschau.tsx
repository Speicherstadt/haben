import { formatEuro, type ReverseChargeIn } from "@haben/core";
import { useEffect, useId, useRef } from "react";
import { formatDate } from "../../lib/format.ts";
import type { previewDatevJournal } from "../../server/functions/datev-journal.ts";
import { ScrollBox } from "../ScrollTable.tsx";
import { Select } from "../Select.tsx";
import { Status } from "../Status.tsx";

export type JournalVorschau = Awaited<ReturnType<typeof previewDatevJournal>>;
export type JournalErgebnis = NonNullable<JournalVorschau["ergebnis"]>;
type RcBuchung = JournalVorschau["rc"][number];
type Problem = JournalVorschau["probleme"][number];

const FALL: Record<ReverseChargeIn, { label: string; kz: string; satz: string }> = {
  eu: { label: "EU-Dienstleistung", kz: "Kz 46/47", satz: "Der Anbieter sitzt in einem anderen EU-Land, etwa bei Software oder Werbung." },
  drittland: {
    label: "Drittland",
    kz: "Kz 84/85",
    satz: "Der Anbieter sitzt außerhalb der EU, oder er liefert aus dem EU-Ausland Ware und baut sie hier ein.",
  },
  bau: { label: "Bau und andere Fälle", kz: "Kz 84/85", satz: "Der Anbieter sitzt in Deutschland, etwa bei Bauleistungen oder Gebäudereinigung." },
};
const FAELLE = Object.entries(FALL).map(([value, { label, satz }]) => ({ value, label, description: satz }));

/** Der Knopf, der gerechnet hat, ist weg; der Fokus geht auf die Überschrift dessen, was stattdessen kommt */
function useFokusBeimErscheinen(fokus: boolean) {
  const ueberschrift = useRef<HTMLHeadingElement>(null);
  const beimErscheinen = useRef(fokus);
  useEffect(() => {
    if (beimErscheinen.current) ueberschrift.current?.focus();
  }, []);
  return ueberschrift;
}

/** Fälle des § 13b zum Prüfen, die ohne Vorschlag zuerst */
export function RcFaelleTabelle(props: {
  fokus: boolean;
  rc: RcBuchung[];
  faelle: Record<string, ReverseChargeIn>;
  disabled: boolean;
  fehler: (id: string) => string | undefined;
  onChange: (id: string, fall: ReverseChargeIn) => void;
}) {
  const { rc, faelle, disabled, fehler, onChange } = props;
  const ueberschrift = useFokusBeimErscheinen(props.fokus);
  const sortiert = [...rc].sort((a, b) => Number(a.vorschlag !== null) - Number(b.vorschlag !== null) || a.date.localeCompare(b.date));
  return (
    <section className="stack" aria-labelledby="datev-rc-heading">
      <h3 id="datev-rc-heading" ref={ueberschrift} tabIndex={-1} style={{ margin: 0 }}>
        Rechnungen, für die du die Steuer schuldest (§ 13b UStG)
      </h3>
      <p className="small muted" style={{ margin: 0 }}>
        Entscheidend ist, wo der Anbieter sitzt, der die Rechnung geschrieben hat, und was er geliefert hat. Der Vorschlag kommt aus dem Steuerschlüssel oder
        dem Konto und kann falsch sein: Vergleiche ihn mit der Rechnung. „Kz“ ist die Kennzahl in deiner Umsatzsteuer-Voranmeldung.
      </p>
      <ul className="small muted" style={{ margin: 0 }}>
        {Object.values(FALL).map(({ label, kz, satz }) => (
          <li key={label}>
            {label} ({kz}): {satz}
          </li>
        ))}
      </ul>
      <ScrollBox label="Fälle nach § 13b">
        <table className="data-table stack-table" aria-label="Fälle nach § 13b">
          <thead>
            <tr>
              <th>Buchung</th>
              <th>Datum</th>
              <th>Anbieter</th>
              <th className="num">Betrag</th>
              <th>Steuerschlüssel</th>
              <th>Fall</th>
            </tr>
          </thead>
          <tbody>
            {sortiert.map((b) => (
              <tr key={b.externalId}>
                <td data-label="Buchung">{b.name}</td>
                <td data-label="Datum">{formatDate(b.date)}</td>
                <td data-label="Anbieter">{b.gegenpartei || b.text || "Nicht angegeben"}</td>
                <td data-label="Betrag" className="num">
                  {formatEuro(b.amount)}
                </td>
                <td data-label="Steuerschlüssel">{b.womit.art === "konto" ? `Konto ${b.womit.wert}` : b.womit.wert}</td>
                <td data-label="Fall">
                  {b.gebucht ? (
                    `${b.fall ? FALL[b.fall].label : ""}, gebucht`
                  ) : (
                    <FallWahl
                      buchung={b}
                      gewaehlt={faelle[b.externalId]}
                      fehler={fehler(b.externalId)}
                      disabled={disabled}
                      onChange={(fall) => onChange(b.externalId, fall)}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollBox>
    </section>
  );
}

function FallWahl(props: {
  buchung: RcBuchung;
  gewaehlt: ReverseChargeIn | undefined;
  fehler: string | undefined;
  disabled: boolean;
  onChange: (fall: ReverseChargeIn) => void;
}) {
  const { buchung, gewaehlt, fehler, disabled, onChange } = props;
  const notiz = useId();
  const nurVorschlag = !gewaehlt && buchung.vorschlag !== null;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <Select
        label={`Fall für Buchung ${buchung.name}`}
        options={FAELLE}
        value={gewaehlt ?? buchung.vorschlag}
        placeholder="Bitte wählen"
        disabled={disabled}
        aria-invalid={fehler ? true : undefined}
        aria-describedby={fehler || nurVorschlag ? notiz : undefined}
        onChange={(wert) => onChange(wert as ReverseChargeIn)}
      />
      {fehler ? (
        <span id={notiz} className="field-error">
          {fehler}
        </span>
      ) : (
        nurVorschlag && (
          <span id={notiz}>
            <Status tone="info" emphasis="notice">
              Vorschlag, bitte prüfen
            </Status>
          </span>
        )
      )}
    </div>
  );
}

/** Was Haben nicht übernehmen kann, vollständig auf einmal */
export function ProblemeTabelle({ probleme, gesamt, fokus }: { probleme: Problem[]; gesamt: number; fokus: boolean }) {
  const ueberschrift = useFokusBeimErscheinen(fokus);
  const amStapel = probleme.filter((p) => !p.buchung);
  const anBuchungen = probleme.filter((p) => p.buchung);
  return (
    <section className="stack" aria-labelledby="datev-probleme-heading">
      <h3 id="datev-probleme-heading" ref={ueberschrift} tabIndex={-1} style={{ margin: 0 }}>
        Das kann Haben nicht buchen
      </h3>
      <p className="small muted" style={{ margin: 0 }}>
        Haben bucht den ganzen Stapel oder nichts: Fehlte ein Teil, stimmten Ergebnis und Umsatzsteuer nicht.
      </p>
      {amStapel.map((p) => (
        <div className="banner banner-warn" role="note" key={p.grund}>
          {p.grund} {p.abhilfe}
        </div>
      ))}
      {anBuchungen.length > 0 && (
        <ScrollBox label="Nicht übernehmbare Buchungen">
          <table className="data-table stack-table" aria-label="Nicht übernehmbare Buchungen">
            <thead>
              <tr>
                <th>Buchung</th>
                <th>Datum</th>
                <th>Text</th>
                <th className="num">Betrag</th>
                <th>Grund und Abhilfe</th>
              </tr>
            </thead>
            <tbody>
              {anBuchungen.map((p) => (
                <tr key={`${p.name}|${p.grund}`}>
                  <td data-label="Buchung">{p.name}</td>
                  <td data-label="Datum">{formatDate(p.buchung!.date)}</td>
                  <td data-label="Text">{[p.buchung!.beleg, p.buchung!.text].filter(Boolean).join(" · ") || "Nicht angegeben"}</td>
                  <td data-label="Betrag" className="num">
                    {formatEuro(p.buchung!.amount)}
                  </td>
                  <td data-label="Grund und Abhilfe">
                    {p.grund}
                    <div className="small muted">{p.abhilfe}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      )}
      {gesamt > probleme.length && (
        <p className="small muted" style={{ margin: 0 }}>
          Dazu {gesamt - probleme.length} weitere.
        </p>
      )}
    </section>
  );
}

/** `fokus`: Der Knopf, der gerechnet hat, ist weg; der Fokus geht auf die Überschrift der Zahlen */
export function JournalZahlen({ ergebnis, fokus }: { ergebnis: JournalErgebnis; fokus: boolean }) {
  const ueberschrift = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (fokus) ueberschrift.current?.focus();
  }, [fokus]);
  return (
    <section className="stack" aria-labelledby="datev-zahlen-heading">
      <h3 id="datev-zahlen-heading" ref={ueberschrift} tabIndex={-1} style={{ margin: 0 }}>
        So stehen die Bücher danach
      </h3>
      <p className="small muted" style={{ margin: 0 }}>
        {ergebnis.neu === 0
          ? "Alle Buchungen stehen schon im Journal, es kommt keine dazu."
          : `${neuText(ergebnis)} Vergleiche vor dem Buchen das Ergebnis mit dem Jahresabschluss oder der EÜR, Aktiva und Passiva mit der Bilanz und die Umsatzsteuer mit der Umsatzsteuererklärung.`}
      </p>
      <ScrollBox label="Ergebnis je Geschäftsjahr">
        <table className="data-table" aria-label="Ergebnis je Geschäftsjahr">
          <thead>
            <tr>
              <th>Geschäftsjahr</th>
              <th className="num">Ergebnis</th>
              <th className="num">Aktiva</th>
              <th className="num">Passiva</th>
            </tr>
          </thead>
          <tbody>
            {ergebnis.jahre.map((j) => (
              <tr key={j.jahr}>
                <td>{j.jahr}</td>
                <td className="num">{formatEuro(j.ergebnis)}</td>
                <td className="num">{formatEuro(j.aktiva)}</td>
                <td className="num">{formatEuro(j.passiva)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollBox>
      <SteuerTabelle zeilen={ergebnis.umsatzsteuer} />
      {ergebnis.hinweise.map((hinweis) => (
        <div className="banner banner-info" role="note" key={hinweis}>
          {hinweis}
        </div>
      ))}
    </section>
  );
}

const neuText = ({ neu, vorhanden }: JournalErgebnis) =>
  `${neu === 1 ? "Eine neue Buchung" : `${neu} neue Buchungen`}${vorhanden > 0 ? `, ${vorhanden} stehen schon im Journal` : ""}. Noch ist nichts gebucht.`;

/** Die Richtung steht im Wort, der Betrag ohne Vorzeichen */
export const zahllastName = (zahllast: number) => (zahllast < 0 ? "Erstattung" : "Zahllast");
export const zahllastText = (zahllast: number) => (zahllast === 0 ? formatEuro(0) : `${zahllastName(zahllast)} ${formatEuro(Math.abs(zahllast))}`);

function SteuerTabelle({ zeilen }: { zeilen: JournalErgebnis["umsatzsteuer"] }) {
  return (
    <ScrollBox label="Umsatzsteuer je Kalenderjahr">
      <table className="data-table" aria-label="Umsatzsteuer je Kalenderjahr">
        <thead>
          <tr>
            <th>Kalenderjahr</th>
            <th className="num">Umsatz 19 % (Kz 81)</th>
            <th className="num">Umsatz 7 % (Kz 86)</th>
            <th className="num">§ 13b EU (Kz 46)</th>
            <th className="num">§ 13b übrige Fälle (Kz 84)</th>
            <th className="num">Vorsteuer</th>
            <th className="num">Zahllast oder Erstattung</th>
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={z.jahr}>
              <td>{z.jahr}</td>
              <td className="num">{formatEuro(z.umsatz19)}</td>
              <td className="num">{formatEuro(z.umsatz7)}</td>
              <td className="num">{formatEuro(z.kz46)}</td>
              <td className="num">{formatEuro(z.kz84)}</td>
              <td className="num">{formatEuro(z.vorsteuer)}</td>
              <td className="num">{zahllastText(z.zahllast)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}
