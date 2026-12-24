import { formatEuro, type ReverseChargeIn } from "@haben/core";
import { formatDate } from "../../lib/format.ts";
import type { previewBuchhaltungsbutlerJournal } from "../../server/functions/buchhaltungsbutler.ts";
import { ScrollBox } from "../ScrollTable.tsx";
import { Select } from "../Select.tsx";

export type JournalVorschau = Awaited<ReturnType<typeof previewBuchhaltungsbutlerJournal>>;
export type JournalErgebnis = NonNullable<JournalVorschau["ergebnis"]>;
type RcBuchung = JournalVorschau["rc"][number];

const FALL_LABEL: Record<ReverseChargeIn, string> = {
  eu: "EU-Dienstleistung (Kz 46/47)",
  drittland: "Drittland (Kz 84/85)",
  bau: "Bau und andere Fälle (Kz 84/85)",
};
const FAELLE = Object.entries(FALL_LABEL).map(([value, label]) => ({ value, label }));

/** Fälle des § 13b zum Prüfen, die ohne Vorschlag zuerst */
export function RcFaelleTabelle(props: {
  rc: RcBuchung[];
  faelle: Record<string, ReverseChargeIn>;
  disabled: boolean;
  onChange: (id: string, fall: ReverseChargeIn) => void;
}) {
  const { rc, faelle, disabled, onChange } = props;
  const sortiert = [...rc].sort((a, b) => Number(a.vorschlag !== null) - Number(b.vorschlag !== null) || a.date.localeCompare(b.date));
  return (
    <section className="stack" aria-labelledby="bhb-rc-heading">
      <h3 id="bhb-rc-heading" style={{ margin: 0 }}>
        Rechnungen, für die du die Steuer schuldest (§ 13b UStG)
      </h3>
      <p className="small muted" style={{ margin: 0 }}>
        Entscheidend ist, wo der Anbieter sitzt, der die Rechnung geschrieben hat, und was er geliefert hat. Der Vorschlag kommt aus dem Steuerschlüssel oder
        dem Konto und kann falsch sein: Vergleiche ihn mit der Rechnung.
      </p>
      <ul className="small muted" style={{ margin: 0 }}>
        <li>EU-Dienstleistung: Der Anbieter sitzt in einem anderen EU-Land, etwa Software oder Werbung.</li>
        <li>Drittland: Der Anbieter sitzt außerhalb der EU, oder er liefert aus dem EU-Ausland Ware und baut sie hier ein.</li>
        <li>Bau und andere Fälle: Der Anbieter sitzt in Deutschland, etwa bei Bauleistungen oder Gebäudereinigung.</li>
      </ul>
      <ScrollBox label="Fälle nach § 13b">
        <table className="data-table stack-table" aria-label="Fälle nach § 13b">
          <thead>
            <tr>
              <th>Buchung</th>
              <th>Datum</th>
              <th>Anbieter</th>
              <th className="num">Betrag</th>
              <th>Schlüssel</th>
              <th>Fall</th>
            </tr>
          </thead>
          <tbody>
            {sortiert.map((b) => (
              <tr key={b.externalId}>
                <td data-label="Buchung">{b.externalId}</td>
                <td data-label="Datum">{formatDate(b.date)}</td>
                <td data-label="Anbieter">{b.gegenpartei || b.text || "Nicht angegeben"}</td>
                <td data-label="Betrag" className="num">
                  {formatEuro(b.amount)}
                </td>
                <td data-label="Schlüssel">{b.womit.art === "konto" ? `Konto ${b.womit.wert}` : b.womit.wert}</td>
                <td data-label="Fall">
                  {b.gebucht ? (
                    `${b.fall ? FALL_LABEL[b.fall] : ""}, gebucht`
                  ) : (
                    <Select
                      label={`Fall für Buchung ${b.externalId}`}
                      options={FAELLE}
                      value={faelle[b.externalId] ?? b.vorschlag}
                      placeholder="Bitte wählen"
                      disabled={disabled}
                      onChange={(wert) => onChange(b.externalId, wert as ReverseChargeIn)}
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

export function JournalZahlen({ ergebnis }: { ergebnis: JournalErgebnis }) {
  return (
    <section className="stack" aria-labelledby="bhb-zahlen-heading">
      <h3 id="bhb-zahlen-heading" style={{ margin: 0 }}>
        So stehen die Bücher danach
      </h3>
      <p className="small muted" style={{ margin: 0 }}>
        {ergebnis.neu === 0 ? "Alle Buchungen stehen schon im Journal, es kommt keine dazu." : neuText(ergebnis)} Vergleiche die Zahlen mit den Auswertungen in
        BuchhaltungsButler.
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

function SteuerTabelle({ zeilen }: { zeilen: JournalErgebnis["umsatzsteuer"] }) {
  return (
    <ScrollBox label="Umsatzsteuer je Kalenderjahr">
      <table className="data-table" aria-label="Umsatzsteuer je Kalenderjahr">
        <thead>
          <tr>
            <th>Kalenderjahr</th>
            <th className="num">Umsatz 19 % (Kz 81)</th>
            <th className="num">Umsatz 7 % (Kz 86)</th>
            <th className="num">§ 13b EU-Dienstleistung (Kz 46)</th>
            <th className="num">§ 13b übrige Fälle (Kz 84)</th>
            <th className="num">Vorsteuer</th>
            <th className="num">Zahllast (−: Erstattung)</th>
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
              <td className="num">{formatEuro(z.zahllast)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}
