import { formatEuro, formatPercent } from "@haben/core";
import { Link, createFileRoute } from "@tanstack/react-router";
import { z } from "zod/mini";
import { ScrollTable } from "../../components/ScrollTable.tsx";
import { Status } from "../../components/Status.tsx";
import { formatDate } from "../../lib/format.ts";
import { menueGruppe } from "../../lib/menue-gruppe.ts";
import { projektStatus } from "../../lib/projektbudget.ts";
import { siehtSeite } from "../../lib/rollen.ts";
import { tabTitel } from "../../lib/tab-titel.ts";
import { getProjects } from "../../server/functions/projekte.ts";
import styles from "../../styles/auswertungen.css?url";

/*
 * Auswertungen › Projekte: Budget, Verbrauch und Rest je Projekt über alle Kunden. Verbraucht ist das Netto der
 * festgeschriebenen Rechnungen samt Stornos und Korrekturen, unabhängig vom Zeitraum; offene Entwürfe stehen als geplant daneben.
 */

export const Route = createFileRoute("/_app/auswertungen_/projekte")({
  validateSearch: z.object({
    /** Archivierte Projekte mit anzeigen */
    archiv: z.optional(z.boolean()),
  }),
  loaderDeps: ({ search }) => ({ archiv: search.archiv ?? false }),
  loader: ({ deps }) => getProjects({ data: deps.archiv ? {} : { archived: false } }),
  head: () => ({ meta: [{ title: tabTitel("Projekte") }], links: [{ rel: "stylesheet", href: styles }] }),
  component: ProjektePage,
});

function ProjektePage() {
  const projekte = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const { archiv = false } = Route.useSearch();
  const aktiv = projekte.filter((p) => !p.archived);
  const ueberschritten = aktiv.filter((p) => p.figures.overrun).length;
  const abgelaufen = aktiv.filter((p) => p.figures.expired).length;
  const mitBudget = aktiv.filter((p) => p.budgetCents !== null);
  const rest = mitBudget.reduce((summe, p) => summe + p.figures.rest!, 0);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/auswertungen", user.role === "inhaber")}</div>
          <h1>Projekte</h1>
        </div>
        <div className="actions">
          <Link className="btn" to="/auswertungen/projekte" search={archiv ? {} : { archiv: true }}>
            {archiv ? "Archivierte ausblenden" : "Archivierte anzeigen"}
          </Link>
        </div>
      </div>
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Abgerechnet ist das Netto der festgeschriebenen Rechnungen eines Projekts, Stornos und Korrekturen verrechnet, über die ganze Laufzeit. Offene Entwürfe
        stehen daneben. Projekte legst du beim Kunden an.
      </p>
      {projekte.length === 0 ? (
        <section className="card">
          <p className="muted" style={{ margin: 0 }}>
            Noch kein Projekt. Leg eins beim Kunden unter <Link to="/kontakte">Kontakte</Link> an, dann ordnest du ihm Rechnungen zu.
          </p>
        </section>
      ) : (
        <>
          <p className="ergebnis-satz">
            {aktiv.length} {aktiv.length === 1 ? "laufendes Projekt" : "laufende Projekte"}
            {mitBudget.length > 0 && `, zusammen ${formatEuro(rest)} Budget übrig`}
            {ueberschritten > 0 && `, ${ueberschritten} über dem Budget`}
            {abgelaufen > 0 && `, ${abgelaufen} nach dem Ende`}.
          </p>
          <section className="card" aria-labelledby="projekte-liste">
            <h2 id="projekte-liste">Budget und Rest</h2>
            <ScrollTable className="report-table">
              <thead>
                <tr>
                  <th scope="col">Projekt</th>
                  <th scope="col">Kunde</th>
                  <th scope="col" className="amount">
                    Budget
                  </th>
                  <th scope="col" className="amount">
                    Abgerechnet
                  </th>
                  <th scope="col" className="amount">
                    Anteil
                  </th>
                  <th scope="col" className="amount">
                    Rest
                  </th>
                  <th scope="col" className="amount">
                    In Entwürfen
                  </th>
                  <th scope="col">Ende</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {projekte.map((p) => {
                  const status = projektStatus(p);
                  return (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>
                        {siehtSeite(user.role, `/kontakte/${p.contactId}`) ? (
                          <Link to="/kontakte/$id" params={{ id: p.contactId }}>
                            {p.customer}
                          </Link>
                        ) : (
                          p.customer
                        )}
                      </td>
                      <td className="amount">{p.budgetCents === null ? "–" : formatEuro(p.budgetCents)}</td>
                      <td className="amount">{formatEuro(p.used)}</td>
                      <td className="amount">{p.figures.usedBp === null ? "–" : formatPercent(p.figures.usedBp)}</td>
                      <td className="amount">{p.figures.rest === null ? "–" : formatEuro(p.figures.rest)}</td>
                      <td className="amount">{p.planned === 0 ? "–" : formatEuro(p.planned)}</td>
                      <td>{p.endsOn ? formatDate(p.endsOn) : "–"}</td>
                      <td>
                        <Status tone={status.tone}>{status.text}</Status>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </ScrollTable>
          </section>
        </>
      )}
    </>
  );
}
