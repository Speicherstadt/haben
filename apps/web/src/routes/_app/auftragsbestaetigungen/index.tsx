import { formatEuro } from "@haben/core";
import { Link, createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { Field } from "../../../components/Field.tsx";
import { ScrollTable } from "../../../components/ScrollTable.tsx";
import { formatDate } from "../../../lib/format.ts";
import { menueGruppe } from "../../../lib/menue-gruppe.ts";
import { getOrderConfirmations } from "../../../server/functions/order-confirmations.ts";

export const Route = createFileRoute("/_app/auftragsbestaetigungen/")({
  validateSearch: z.object({ suche: z.string().max(100).optional(), seite: z.int().min(1).max(10_000_000).optional() }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => getOrderConfirmations({ data: { search: deps.suche, page: deps.seite } }),
  head: () => ({ meta: [{ title: "Auftragsbestätigungen · Haben" }] }),
  component: OrderConfirmationsPage,
});

function OrderConfirmationsPage() {
  const { data, total, limit, offset } = Route.useLoaderData();
  const { suche, seite = 1 } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/auftragsbestaetigungen")}</div>
          <h1>Auftragsbestätigungen</h1>
        </div>
        <div className="actions">
          <Link to="/auftragsbestaetigungen/neu" className="btn btn-primary">
            Neue Auftragsbestätigung
          </Link>
        </div>
      </div>
      <form
        className="filter-row"
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get("suche")?.toString().trim();
          void navigate({ search: { suche: value || undefined } });
        }}
      >
        <Field label="Auftragsbestätigungen durchsuchen" hideLabel style={{ flex: "1 1 260px", maxWidth: 420 }}>
          {(control) => (
            <input
              {...control}
              key={suche ?? ""}
              name="suche"
              type="search"
              defaultValue={suche}
              maxLength={100}
              placeholder="Nummer, Kunde oder externe Referenz"
            />
          )}
        </Field>
        <button type="submit" className="btn">
          Suchen
        </button>
      </form>
      <section className="card" aria-label="Liste der Auftragsbestätigungen">
        {data.length === 0 ? (
          <p className="muted">{suche ? "Keine Auftragsbestätigung gefunden." : "Keine Auftragsbestätigungen vorhanden."}</p>
        ) : (
          <ScrollTable className="report-table" aria-label="Festgeschriebene Auftragsbestätigungen">
            <thead>
              <tr>
                <th>Nummer</th>
                <th>Kunde</th>
                <th>Datum</th>
                <th>Externe Referenz</th>
                <th className="num">Brutto</th>
                <th>PDF</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="mono">
                    <Link to="/auftragsbestaetigungen/$id" params={{ id: row.id }}>
                      {row.number}
                    </Link>
                  </th>
                  <td>{row.customer}</td>
                  <td>{formatDate(row.issueDate)}</td>
                  <td>{row.externalSource ? `${row.externalSource} · ${row.externalId}` : "–"}</td>
                  <td className="num">{formatEuro(row.gross)}</td>
                  <td>
                    <a href={`/api/auftragsbestaetigung/${row.id}`} aria-label={`PDF herunterladen für ${row.number}`}>
                      PDF herunterladen
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
        )}
        {(offset > 0 || offset + limit < total) && (
          <nav className="actions" aria-label="Seiten der Auftragsbestätigungen">
            {seite > 1 && (
              <Link className="btn" to="/auftragsbestaetigungen" search={{ suche, seite: seite - 1 }}>
                Vorherige Seite
              </Link>
            )}
            {offset + limit < total && (
              <Link className="btn" to="/auftragsbestaetigungen" search={{ suche, seite: seite + 1 }}>
                Nächste Seite
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
