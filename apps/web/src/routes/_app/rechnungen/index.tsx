import { tabTitel } from "../../../lib/tab-titel.ts";
import { formatEuro, inCentRange, parseEuroSearchRange } from "@haben/core";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { z } from "zod/mini";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { useVorschauFenster, VorschauKnopf } from "../../../components/DokumentVorschau.tsx";
import { FilterLeiste, FilterSuche, textInAdresse, useTextInAdresse, zaehlerText } from "../../../components/ListenFilter.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { ZeilenAktionen } from "../../../components/ZeilenAktionen.tsx";
import { ZeitraumPicker } from "../../../components/ZeitraumPicker.tsx";
import { isoDatum, zeitraumGesetzt } from "../../../lib/listen-zeitraum.ts";
import { FILTER_NAME, filterRechnungen, RECHNUNGSFILTER } from "../../../lib/rechnungsliste.ts";
import { ForeignInvoiceImport } from "../../../components/ForeignInvoiceImport.tsx";
import { PostfachAusgang } from "../../../components/PostfachAusgang.tsx";
import { InvoiceTabs } from "../../../components/InvoiceTabs.tsx";
import { InvoiceStatus } from "../../../components/InvoiceStatus.tsx";
import { rechnungBild } from "../../../lib/dokument-vorschau.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useBereichAktiv } from "../../../lib/use-bereich.ts";
import { formatDate } from "../../../lib/format.ts";
import { VARIANT_TITLE } from "../../../lib/invoice.ts";
import { useTextTreffer } from "../../../lib/use-text-treffer.ts";
import { copyInvoiceAsDraft, getInvoiceTextHits, getInvoices, removeInvoiceDraft } from "../../../server/functions/invoices.ts";
import styles from "../../../styles/dokument-vorschau.css?url";
import aktionenStyles from "../../../styles/zeilen-aktionen.css?url";
import { Icon } from "../../../components/Icon.tsx";
import { menueGruppe } from "../../../lib/menue-gruppe.ts";
import { RechnungFenster } from "./-rechnung-fenster.tsx";

export const Route = createFileRoute("/_app/rechnungen/")({
  validateSearch: z.object({
    suche: z.optional(textInAdresse(z.string())),
    status: z.optional(z.enum(RECHNUNGSFILTER)),
    von: z.optional(isoDatum),
    bis: z.optional(isoDatum),
    /** Aus einem Beleg eingelieferte Gutschrift (#2584): Das Formular „Zu übernehmen“ öffnet diesen Eintrag */
    uebernehmen: z.optional(z.uuid()),
  }),
  loader: () => getInvoices(),
  head: () => ({
    meta: [{ title: tabTitel("Rechnungen") }],
    links: [
      { rel: "stylesheet", href: styles },
      { rel: "stylesheet", href: aktionenStyles },
    ],
  }),
  component: InvoicesPage,
});

const ladeTextTreffer = (suche: string) => getInvoiceTextHits({ data: { suche } });

function InvoicesPage() {
  const invoices = Route.useLoaderData();
  const rolle = Route.useRouteContext().user.role;
  const inhaber = rolle === "inhaber";
  const { suche, status, von, bis, uebernehmen } = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const [query, setQuery] = useTextInAdresse(suche, (suche) => void navigate({ search: { suche, status, von, bis }, replace: true, resetScroll: false }));
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<{ id: string; customer: string } | null>(null);
  const schreiben = useBereichAktiv("rechnungserstellung");
  const copyInvoice = useServerFn(copyInvoiceAsDraft);
  const deleteInvoice = useServerFn(removeInvoiceDraft);
  const { busy, notice, run } = useAction();
  const onDuplicate = (id: string) =>
    void run(async () => {
      const draft = await copyInvoice({ data: id });
      await navigate({ to: "/rechnungen/$id", params: { id: draft.id } });
    });
  const onDeleteDraft = () => {
    if (!deleting) return;
    const { id } = deleting;
    void run(async () => {
      await deleteInvoice({ data: id });
      await router.invalidate();
    });
  };
  const needle = query.trim().toLowerCase();
  const range = parseEuroSearchRange(query);
  // Positionen, Einleitung, Hinweis und Lieferscheinnummer durchsucht der Server (#2075)
  const nachText = useTextTreffer(query, ladeTextTreffer, invoices);
  const gesucht = needle
    ? invoices.filter(
        (invoice) =>
          nachText.has(invoice.id) ||
          (range !== null && inCentRange(range, invoice.gross)) ||
          [invoice.number, invoice.customer, invoice.contactName, invoice.buyerOrderReference, invoice.sellerOrderReference].some((v) =>
            v?.toLowerCase().includes(needle),
          ),
      )
    : invoices;
  const { treffer: shown, ueberfaellig } = filterRechnungen(gesucht, { status, von, bis });
  const fenster = useVorschauFenster(shown.map((invoice) => invoice.id));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/rechnungen", inhaber)}</div>
          <h1>Rechnungen</h1>
        </div>
        {inhaber && (
          <div className="actions">
            <button type="button" className="btn" onClick={() => setImporting(true)}>
              Ausgangsrechnung hochladen
            </button>
            {schreiben && (
              <Link to="/rechnungen/neu" className="btn btn-primary">
                Neue Rechnung
              </Link>
            )}
          </div>
        )}
      </div>
      {/* Wiederkehrend und Mahnwesen sind Arbeit des Inhabers */}
      {inhaber && <InvoiceTabs />}
      {inhaber && importing && <ForeignInvoiceImport onClose={() => setImporting(false)} />}
      {inhaber && <PostfachAusgang eingehend={uebernehmen} />}
      <NoticeBanner notice={notice} />
      {invoices.length > 0 && (
        <FilterLeiste label="Rechnungen filtern" zaehler={zaehlerText(shown.length, invoices.length, ["Rechnung", "Rechnungen", "Rechnungen"])}>
          <FilterSuche label="Rechnungen durchsuchen" placeholder="Suchen: Nummer, Kunde oder Text" value={query} onChange={setQuery} />
          <ZeitraumPicker
            zeitraum={{ von, bis }}
            onChange={(z) => void navigate({ search: (prev) => ({ ...prev, von: z.von, bis: z.bis }), resetScroll: false })}
          />
          <nav aria-label="Filter" className="chip-row">
            {[undefined, ...RECHNUNGSFILTER].map((gruppe) => (
              <Link key={gruppe ?? "alle"} to="/rechnungen" search={(prev) => ({ ...prev, status: gruppe })} activeOptions={{ exact: true }} className="chip">
                {gruppe ? FILTER_NAME[gruppe] : "Alle"}
                {gruppe === "ueberfaellig" && ` · ${ueberfaellig}`}
              </Link>
            ))}
          </nav>
        </FilterLeiste>
      )}
      <section className="card" aria-label="Rechnungsliste">
        {invoices.length === 0 ? (
          <>
            <p className="muted" style={{ margin: 0 }}>
              {inhaber && schreiben ? "Hier stehen die Rechnungen, die du an Kunden schreibst." : "Hier stehen die Rechnungen an Kunden."}
            </p>
            {inhaber && schreiben && (
              <Link to="/rechnungen/neu" className="btn btn-primary" style={{ alignSelf: "flex-start" }}>
                Neue Rechnung
              </Link>
            )}
          </>
        ) : shown.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Keine Rechnung{needle && ` passt zu „${query}“`}
            {zeitraumGesetzt({ von, bis }) && " in diesem Zeitraum"}
            {status && ` unter „${FILTER_NAME[status]}“`}.{" "}
            <Link
              to="/rechnungen"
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
              <div>Datum</div>
              <div className="num">Brutto</div>
              <div>Status</div>
            </div>
            {shown.map((invoice) => (
              <div key={invoice.id} className="doc-wrap">
                <VorschauKnopf
                  bild={rechnungBild(invoice.id, invoice.number)}
                  name={`${invoice.customer}, ${invoice.number ?? "Entwurf"}`}
                  onOeffnen={(knopf) => fenster.oeffnen(invoice.id, knopf)}
                />
                <Link to="/rechnungen/$id" params={{ id: invoice.id }} className="table-row invoice-cols">
                  <div className="mono small">{invoice.number ?? "–"}</div>
                  <div>
                    {invoice.customer}
                    {invoice.variant && (
                      <span className="small muted" style={{ display: "block" }}>
                        {VARIANT_TITLE[invoice.variant]}
                      </span>
                    )}
                  </div>
                  <div className="muted small">{formatDate(invoice.issueDate)}</div>
                  <div className="num">{formatEuro(invoice.gross)}</div>
                  <div>
                    <InvoiceStatus invoice={invoice} />
                    {invoice.mailed && (
                      <span className="small muted mail-mark" title="per E-Mail versendet">
                        <Icon name="mail" size={14} />
                        <span className="visually-hidden"> per E-Mail versendet</span>
                      </span>
                    )}
                  </div>
                </Link>
                <ZeilenAktionen
                  name={`${invoice.number ?? "Entwurf"}, ${invoice.customer}`}
                  pdfUrl={invoice.number ? `/api/rechnung/${invoice.id}/pdf` : `/api/entwurf/rechnung/${invoice.id}`}
                  busy={busy}
                  items={[
                    { key: "open", label: invoice.number ? "Öffnen" : "Entwurf öffnen", icon: "invoice", href: `/rechnungen/${invoice.id}` },
                    ...(inhaber && schreiben && invoice.kind === "rechnung" && invoice.variant === null
                      ? [{ key: "duplicate", label: "Duplizieren", icon: "copy" as const, onSelect: () => onDuplicate(invoice.id) }]
                      : []),
                    ...(inhaber && !invoice.number
                      ? [
                          {
                            key: "delete",
                            label: "Entwurf löschen",
                            icon: "trash" as const,
                            danger: true,
                            trenner: true,
                            onSelect: () => setDeleting({ id: invoice.id, customer: invoice.customer }),
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
            ))}
            <RechnungFenster rechnungen={shown} fenster={fenster} rolle={rolle} />
          </div>
        )}
      </section>
      <ConfirmDialog
        open={deleting !== null}
        title="Entwurf löschen?"
        confirmLabel="Entwurf löschen"
        danger
        onConfirm={onDeleteDraft}
        onClose={() => setDeleting(null)}
      >
        Der Entwurf{deleting?.customer ? ` für ${deleting.customer}` : ""} wird endgültig entfernt. Das lässt sich nicht rückgängig machen.
      </ConfirmDialog>
    </>
  );
}
