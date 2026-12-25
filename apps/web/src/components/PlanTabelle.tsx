import {
  einzelnUebernommen,
  formatEuro,
  MONTHS,
  planAnsicht,
  planBestandteile,
  planZeileSchluessel,
  type BwaForm,
  type Cents,
  type PlanHerkunft,
  type PlanZeile,
} from "@haben/core";
import { Link } from "@tanstack/react-router";
import { euroAxis } from "../lib/chart.ts";
import { ScrollBox, ScrollTable } from "./ScrollTable.tsx";

/*
 * Plan in den Zeilen der BWA (#1611): Jahr, Herkunft und je Monat ein Betrag. Eine Zeile öffnet darunter, woraus sie besteht.
 * Am Handy fehlen die Monatsspalten (plan.css); die Monate stehen dann in der geöffneten Zeile untereinander.
 */

export const HERKUNFT_TEXT: Record<PlanHerkunft, string> = {
  vorjahr: "Bisherige Buchungen",
  dauerbeleg: "Dauerbelege",
  wiederkehrend: "Wiederkehrende Rechnungen",
  afa: "Anlagenverzeichnis",
  darlehen: "Darlehen",
  hand: "Von Hand",
};

/** Ganze Euro für die Monatsspalten: Zwölf Beträge mit Cent passen nicht nebeneinander, und geplant ist ohnehin geschätzt */
const ganzeEuro = (cents: Cents) => euroAxis.format(Math.round(cents / 100) + 0);

const monatName = (monat: string) => MONTHS[Number(monat.slice(5, 7)) - 1]!;

interface PlanTabelleProps {
  form: BwaForm;
  zeilen: readonly PlanZeile[];
  monate: readonly string[];
  /** Bezeichnung des Jahres, etwa „2027“ oder „2026/27“ */
  jahr: string;
  offen: string | undefined;
  /** Nimmt einzeln Übernommenes wieder heraus; fehlt, wo man nur liest */
  onAusnehmen: ((zeile: PlanZeile) => void) | undefined;
  busy: boolean;
}

export function PlanTabelle({ form, zeilen, monate, jahr, offen, onAusnehmen, busy }: PlanTabelleProps) {
  const ansicht = planAnsicht(form, zeilen, monate);
  const offeneZeile = ansicht.find((z) => z.key === offen && z.art === "zeile");
  return (
    <>
      <section className="card" aria-labelledby="plan-titel">
        <h2 id="plan-titel">Plan {jahr}</h2>
        <p className="small muted">
          Beträge ohne Umsatzsteuer<span className="plan-monat">, Monate in ganzen Euro</span>. Eine Zeile öffnet, woraus sie besteht.
        </p>
        <ScrollBox label={`Plan ${jahr}`}>
          <table className="report-table euer-table plan-tabelle">
            <caption className="visually-hidden">Plan {jahr}</caption>
            <thead>
              <tr>
                <th scope="col">Position</th>
                <th scope="col" className="num">
                  Jahr
                </th>
                {monate.map((monat) => (
                  <th scope="col" className="num plan-monat" key={monat}>
                    <abbr title={monatName(monat)}>{monatName(monat).slice(0, 3)}</abbr>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ansicht.map((z) => (
                <tr key={z.key} className={z.art === "summe" ? "euer-total" : z.art === "ergebnis" ? "euer-result" : undefined}>
                  <th scope="row" className={z.art === "zeile" ? "euer-label" : undefined}>
                    {z.art === "zeile" ? (
                      <Link
                        from="/auswertungen/planung"
                        search={(s) => ({ ...s, zeile: z.key === offen ? undefined : z.key })}
                        hash={z.key === offen ? undefined : "details"}
                        aria-expanded={z.key === offen}
                      >
                        {z.label}
                      </Link>
                    ) : (
                      z.label
                    )}
                    {z.herkuenfte.length > 0 && <div className="small muted">{z.herkuenfte.map((h) => HERKUNFT_TEXT[h]).join(", ")}</div>}
                  </th>
                  <td className="num">{formatEuro(z.jahr)}</td>
                  {z.monate.map((betrag, i) => (
                    <td className="num plan-monat" key={monate[i]}>
                      {ganzeEuro(betrag)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      </section>
      {offeneZeile && (
        <section className="card" id="details" aria-labelledby="details-titel">
          <h2 id="details-titel">
            {offeneZeile.label} · {jahr}
          </h2>
          <ScrollTable className="report-table">
            <caption className="visually-hidden">Woraus {offeneZeile.label} besteht</caption>
            <thead>
              <tr>
                <th scope="col">Herkunft</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col" className="num">
                  Jahr
                </th>
              </tr>
            </thead>
            <tbody>
              {planBestandteile(form, zeilen, offeneZeile.key).map(({ zeile, jahr: betrag }) => (
                <tr key={planZeileSchluessel(zeile)}>
                  <td>{HERKUNFT_TEXT[zeile.herkunft]}</td>
                  <td>
                    {zeile.bezeichnung || "Laufendes"}
                    {onAusnehmen && einzelnUebernommen(zeile) && (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          aria-label={`${zeile.bezeichnung || "Posten"} nicht einplanen`}
                          onClick={() => onAusnehmen(zeile)}
                        >
                          Nicht einplanen
                        </button>
                      </>
                    )}
                  </td>
                  <td className="num">{formatEuro(betrag)}</td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
          <ScrollTable className="report-table plan-monate-handy">
            <caption className="visually-hidden">{offeneZeile.label} je Monat</caption>
            <tbody>
              {offeneZeile.monate.map((betrag, i) => (
                <tr key={monate[i]}>
                  <th scope="row">{monatName(monate[i]!)}</th>
                  <td className="num">{formatEuro(betrag)}</td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
        </section>
      )}
    </>
  );
}
