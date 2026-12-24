import { formatEuro } from "@haben/core";
import { formatDate } from "../../lib/format.ts";
import type { previewBuchhaltungsbutlerJournal } from "../../server/functions/buchhaltungsbutler.ts";
import { ScrollBox } from "../ScrollTable.tsx";
import { Select } from "../Select.tsx";

export type JournalVorschau = Awaited<ReturnType<typeof previewBuchhaltungsbutlerJournal>>;
export type JournalErgebnis = NonNullable<JournalVorschau["ergebnis"]>;
export type RcFall = "eu" | "drittland";
type RcBuchung = JournalVorschau["rc"][number];

const FAELLE = [
  { value: "eu", label: "EU (Kz 46/47)" },
  { value: "drittland", label: "Drittland (Kz 84/85)" },
];
const fallLabel = (fall: RcFall | null) => FAELLE.find((f) => f.value === fall)?.label ?? "";

/** Fälle des § 13b zum Prüfen, die ohne Vorschlag zuerst */
export function RcFaelleTabelle(props: { rc: RcBuchung[]; faelle: Record<string, RcFall>; disabled: boolean; onChange: (id: string, fall: RcFall) => void }) {
  const { rc, faelle, disabled, onChange } = props;
  const sortiert = [...rc].sort((a, b) => Number(a.vorschlag !== null) - Number(b.vorschlag !== null) || a.date.localeCompare(b.date));
  return (
    <section className="stack" aria-labelledby="bhb-rc-heading">
      <h3 id="bhb-rc-heading" style={{ margin: 0 }}>
        Rechnungen aus dem Ausland (§ 13b UStG)
      </h3>
      <p className="small muted" style={{ margin: 0 }}>
        Entscheidend ist, wo der Anbieter sitzt, der die Rechnung geschrieben hat. Der Vorschlag kommt aus dem Steuerschlüssel und kann falsch sein: Vergleiche
        ihn mit der Rechnung.
      </p>
      <ScrollBox label="Fälle nach § 13b">
        <table className="data-table" aria-label="Fälle nach § 13b">
          <thead>
            <tr>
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
                <td>{formatDate(b.date)}</td>
                <td>{b.gegenpartei || b.text || `Buchung ${b.externalId}`}</td>
                <td className="num">{formatEuro(b.amount)}</td>
                <td>{b.womit.art === "konto" ? `Konto ${b.womit.wert}` : b.womit.wert}</td>
                <td>
                  {b.gebucht ? (
                    `${fallLabel(b.fall)}, gebucht`
                  ) : (
                    <Select
                      label={`Fall für Buchung ${b.externalId}`}
                      options={FAELLE}
                      value={faelle[b.externalId] ?? b.vorschlag}
                      placeholder="Bitte wählen"
                      disabled={disabled}
                      onChange={(wert) => onChange(b.externalId, wert as RcFall)}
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
            <th className="num">§ 13b EU (Kz 46)</th>
            <th className="num">§ 13b Drittland (Kz 84)</th>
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
              <td className="num">{formatEuro(z.eu)}</td>
              <td className="num">{formatEuro(z.drittland)}</td>
              <td className="num">{formatEuro(z.vorsteuer)}</td>
              <td className="num">{formatEuro(z.zahllast)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}
