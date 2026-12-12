import { Link, createFileRoute } from "@tanstack/react-router";
import { z } from "zod/mini";
import { FilterLeiste, FilterSuche, textInAdresse, useTextInAdresse, zaehlerText } from "../../../components/ListenFilter.tsx";
import { BillingStatus } from "../../../components/QuoteStatus.tsx";
import { ScrollTable } from "../../../components/ScrollTable.tsx";
import { formatDate } from "../../../lib/format.ts";
import { menueGruppe } from "../../../lib/menue-gruppe.ts";
import { getDeliveryNoteList } from "../../../server/functions/delivery-notes.ts";

export const Route = createFileRoute("/_app/lieferscheine/")({
  validateSearch: z.object({
    suche: z.optional(textInAdresse(z.string())),
    seite: z.optional(z.int().check(z.minimum(1), z.maximum(10_000_000))),
  }),
  loaderDeps: ({ search }) => ({ suche: search.suche?.trim().slice(0, 100) || undefined, seite: search.seite }),
  loader: ({ deps }) => getDeliveryNoteList({ data: { search: deps.suche, page: deps.seite } }),
  head: () => ({ meta: [{ title: "Lieferscheine · Haben" }] }),
  component: DeliveryNotesPage,
});

/** Alle Lieferscheine (#2927); angelegt werden sie an der Auftragsbestätigung, deshalb ohne Knopf „Neu“ */
function DeliveryNotesPage() {
  const { data, total, alle, limit, offset } = Route.useLoaderData();
  const { suche, seite = 1 } = Route.useSearch();
  const navigate = Route.useNavigate();
  // Gesucht wird mit dem gekürzten Text, nicht mit dem rohen aus der Adresse
  const { suche: gesucht } = Route.useLoaderDeps();
  // Gesucht wird auf dem Server; die Adresse bekommt den Text nach einer kurzen Pause, eine neue Suche beginnt auf Seite 1
  const [query, setQuery] = useTextInAdresse(suche, (suche) => void navigate({ search: { suche }, replace: true, resetScroll: false }), "suche", 100);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/lieferscheine")}</div>
          <h1>Lieferscheine</h1>
        </div>
      </div>
      {alle > 0 && (
        <FilterLeiste label="Lieferscheine filtern" zaehler={zaehlerText(total, alle, ["Lieferschein", "Lieferscheine", "Lieferscheinen"])}>
          <FilterSuche
            label="Lieferscheine durchsuchen"
            placeholder="Suchen: Nummer, Kunde oder Auftragsbestätigung"
            value={query}
            maxLength={100}
            onChange={setQuery}
          />
        </FilterLeiste>
      )}
      <section className="card" aria-label="Liste der Lieferscheine">
        {alle === 0 ? (
          <>
            <p className="muted" style={{ margin: 0 }}>
              Hier stehen die Lieferscheine zu deinen Auftragsbestätigungen. Einen Lieferschein legst du an der Auftragsbestätigung an.
            </p>
            <Link to="/auftragsbestaetigungen" className="btn" style={{ alignSelf: "flex-start" }}>
              Zu den Auftragsbestätigungen
            </Link>
          </>
        ) : total === 0 && gesucht ? (
          <p className="muted" style={{ margin: 0 }}>
            Kein Lieferschein passt zu „{gesucht}“.{" "}
            <Link
              to="/lieferscheine"
              onClick={(event) => {
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) setQuery("");
              }}
            >
              Filter zurücksetzen
            </Link>
          </p>
        ) : (
          <ScrollTable className="report-table" aria-label="Lieferscheine">
            <thead>
              <tr>
                <th>Nummer</th>
                <th>Kunde</th>
                <th>Lieferdatum</th>
                <th>Auftragsbestätigung</th>
                <th>Status</th>
                <th>PDF</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.id}>
                  {/* Nummern brechen nicht am Bindestrich um; am Handy rollt die Tabelle */}
                  <th scope="row" className={row.number ? "mono" : undefined} style={{ whiteSpace: "nowrap" }}>
                    <Link to="/lieferscheine/$id" params={{ id: row.id }}>
                      {row.number ?? (row.replacesNumber ? `Korrektur zu ${row.replacesNumber}` : "Ohne Nummer")}
                    </Link>
                  </th>
                  <td>{row.customer}</td>
                  <td>{formatDate(row.deliveryDate)}</td>
                  <td className="mono" style={{ whiteSpace: "nowrap" }}>
                    <Link to="/auftragsbestaetigungen/$id" params={{ id: row.confirmationId }}>
                      {row.confirmationNumber}
                    </Link>
                  </td>
                  <td>
                    <BillingStatus cancelled={row.cancelled !== null} replaced={row.replacedBy !== null} final={row.status === "final"} />
                  </td>
                  <td>
                    {row.number ? (
                      <a href={`/api/dokument/lieferschein/${row.id}?download`} aria-label={`PDF herunterladen für ${row.number}`}>
                        PDF herunterladen
                      </a>
                    ) : (
                      "–"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
        )}
        {(offset > 0 || offset + limit < total) && (
          <nav className="actions" aria-label="Seiten der Lieferscheine">
            {seite > 1 && (
              <Link className="btn" to="/lieferscheine" search={{ suche, seite: seite - 1 }}>
                Vorherige Seite
              </Link>
            )}
            {offset + limit < total && (
              <Link className="btn" to="/lieferscheine" search={{ suche, seite: seite + 1 }}>
                Nächste Seite
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
