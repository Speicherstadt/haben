import { formatEuro, planAusgenommen, planZeileSchluessel, type BwaForm, type PlanZeile } from "@haben/core";
import { ScrollBox } from "./ScrollTable.tsx";

/*
 * Was die Vorbelegung gefunden, aber nicht eingeplant hat (#1611), mit dem Grund. `onUebernehmen` fehlt, wo man nur liest.
 */
export function PlanAusgenommen({
  form,
  zeilen,
  busy,
  onUebernehmen,
}: {
  form: BwaForm;
  zeilen: readonly PlanZeile[];
  busy: boolean;
  onUebernehmen: ((zeile: PlanZeile) => void) | undefined;
}) {
  const posten = planAusgenommen(form, zeilen);
  if (posten.length === 0) return null;
  return (
    <section className="card" aria-labelledby="plan-ausgenommen-titel">
      <h2 id="plan-ausgenommen-titel">Nicht eingeplant</h2>
      <p className="small muted">
        Einmaliges und Beendetes aus deinen Buchungen{" "}
        {onUebernehmen
          ? "und was du ausgenommen hast. Kommt etwas davon wieder, etwa eine jährliche Versicherung, übernimm es."
          : "und von Hand Ausgenommenes."}
      </p>
      <ScrollBox label="Nicht eingeplant">
        <table className="report-table">
          <caption className="visually-hidden">Nicht eingeplant</caption>
          <thead>
            <tr>
              <th scope="col">Posten</th>
              <th scope="col" className="num">
                Jahr
              </th>
              {onUebernehmen && (
                <th scope="col">
                  <span className="visually-hidden">Aktion</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {posten.map(({ zeile, jahr, label }) => (
              <tr key={planZeileSchluessel(zeile)}>
                <th scope="row">
                  {zeile.bezeichnung || label}
                  <div className="small muted">
                    {zeile.bezeichnung && `${label} · `}
                    {zeile.ausgenommen}
                  </div>
                </th>
                <td className="num">{formatEuro(jahr)}</td>
                {onUebernehmen && (
                  <td className="num">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      aria-label={`${zeile.bezeichnung || label} übernehmen`}
                      onClick={() => onUebernehmen(zeile)}
                    >
                      Übernehmen
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollBox>
    </section>
  );
}
