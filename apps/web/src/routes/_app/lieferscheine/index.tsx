import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod/mini";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { FilterLeiste, FilterSuche, textInAdresse, useTextInAdresse, zaehlerText } from "../../../components/ListenFilter.tsx";
import { BillingStatus } from "../../../components/QuoteStatus.tsx";
import { formatDate } from "../../../lib/format.ts";
import { menueGruppe } from "../../../lib/menue-gruppe.ts";
import { useAction } from "../../../lib/use-action.ts";
import { getDeliveryNoteList, newFreeDeliveryNote } from "../../../server/functions/delivery-notes.ts";

export const Route = createFileRoute("/_app/lieferscheine/")({
  validateSearch: z.object({
    suche: z.optional(textInAdresse(z.string())),
    seite: z.optional(z.int().check(z.minimum(1), z.maximum(10_000_000))),
  }),
  loaderDeps: ({ search }) => ({ search: search.suche?.trim().slice(0, 100) || undefined, page: search.seite }),
  loader: ({ deps }) => getDeliveryNoteList({ data: { search: deps.search, page: deps.page } }),
  head: () => ({ meta: [{ title: "Lieferscheine · Haben" }] }),
  component: DeliveryNotesPage,
});

/** Alle Lieferscheine (#2927); „Neuer Lieferschein“ legt einen freien Entwurf ohne Auftragsbestätigung an (#390) */
function DeliveryNotesPage() {
  const { data, total, unfilteredTotal, limit, offset } = Route.useLoaderData();
  const { suche: search, seite: page = 1 } = Route.useSearch();
  const navigate = Route.useNavigate();
  // Gesucht wird mit dem gekürzten Text, nicht mit dem rohen aus der Adresse
  const { search: searched } = Route.useLoaderDeps();
  // Gesucht wird auf dem Server; die Adresse bekommt den Text nach einer kurzen Pause, eine neue Suche beginnt auf Seite 1
  const [query, setQuery] = useTextInAdresse(search, (text) => void navigate({ search: { suche: text }, replace: true, resetScroll: false }), "suche", 100);
  const createDraft = useServerFn(newFreeDeliveryNote);
  const { busy, notice, run } = useAction();
  const onNew = () =>
    run(async () => {
      const draft = await createDraft();
      await navigate({ to: "/lieferscheine/$id", params: { id: draft.id } });
    });
  const newButton = (
    <button type="button" className="btn btn-primary" onClick={() => void onNew()} disabled={busy}>
      Neuer Lieferschein
    </button>
  );
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/lieferscheine")}</div>
          <h1>Lieferscheine</h1>
        </div>
        <div className="actions">{newButton}</div>
      </div>
      <NoticeBanner notice={notice} />
      {unfilteredTotal > 0 && (
        <FilterLeiste label="Lieferscheine filtern" zaehler={zaehlerText(total, unfilteredTotal, ["Lieferschein", "Lieferscheine", "Lieferscheinen"])}>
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
        {unfilteredTotal === 0 ? (
          <>
            <p className="muted" style={{ margin: 0 }}>
              Hier stehen deine Lieferscheine. Einen Lieferschein zu einer Auftragsbestätigung legst du bei der Bestätigung an, einen ohne sie hier, etwa für
              ein Leihgerät.
            </p>
            <div style={{ alignSelf: "flex-start" }}>{newButton}</div>
          </>
        ) : total === 0 && searched ? (
          <p className="muted" style={{ margin: 0 }}>
            Kein Lieferschein passt zu „{searched}“.{" "}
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
          <div className="table">
            <div className="table-row head invoice-cols">
              <div>Nummer</div>
              <div>Kunde</div>
              <div>Lieferdatum</div>
              <div>Auftrags&shy;bestätigung</div>
              <div>Status</div>
            </div>
            {data.map((row) => (
              <Link key={row.id} to="/lieferscheine/$id" params={{ id: row.id }} className="table-row invoice-cols">
                <div className="mono small">{row.number ?? "–"}</div>
                <div>
                  {row.customer || <span className="muted">Ohne Empfänger</span>}
                  {!row.number && row.replacesNumber && (
                    <span className="small muted" style={{ display: "block" }}>
                      Korrektur zu {row.replacesNumber}
                    </span>
                  )}
                </div>
                <div className="muted small">{formatDate(row.deliveryDate)}</div>
                <div className="mono small muted">{row.confirmationNumber ?? "–"}</div>
                <div>
                  <BillingStatus cancelled={row.cancelled !== null} replaced={row.replacedBy !== null} final={row.status === "final"} />
                </div>
              </Link>
            ))}
          </div>
        )}
        {(offset > 0 || offset + limit < total) && (
          <nav className="actions" aria-label="Seiten der Lieferscheine">
            {page > 1 && (
              <Link className="btn" to="/lieferscheine" search={{ suche: search, seite: page - 1 }}>
                Vorherige Seite
              </Link>
            )}
            {offset + limit < total && (
              <Link className="btn" to="/lieferscheine" search={{ suche: search, seite: page + 1 }}>
                Nächste Seite
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
