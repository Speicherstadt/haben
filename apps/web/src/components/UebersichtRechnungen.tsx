import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import type { getInvoiceSummary } from "../server/functions/invoices.ts";
import { InvoiceStatus } from "./InvoiceStatus.tsx";

type Rechnungen = Awaited<ReturnType<typeof getInvoiceSummary>>["recent"];

/** Die zuletzt festgeschriebenen Rechnungen auf der Übersicht, ohne eine der Weg zur ersten */
export function LetzteRechnungen({ recent, schreiben }: { recent: Rechnungen; schreiben: boolean }) {
  return (
    <section className="card" aria-labelledby="invoices-heading">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 id="invoices-heading">Letzte Rechnungen</h2>
        <Link to="/rechnungen" className="small">
          Alle anzeigen
        </Link>
      </div>
      {recent.length === 0 ? (
        <>
          <p className="muted" style={{ margin: 0 }}>
            Noch keine festgeschriebene Rechnung.
          </p>
          {schreiben && (
            <Link to="/rechnungen/neu" className="btn" style={{ alignSelf: "flex-start" }}>
              Erste Rechnung schreiben
            </Link>
          )}
        </>
      ) : (
        <div className="table invoice-table-compact">
          {recent.map((invoice) => (
            <Link key={invoice.id} to="/rechnungen/$id" params={{ id: invoice.id }} className="table-row invoice-cols-compact">
              <div className="mono small">{invoice.number}</div>
              <div title={invoice.customerLabel}>{invoice.customerLabel}</div>
              <div className="num">{formatEuro(invoice.gross)}</div>
              <div>
                <InvoiceStatus invoice={invoice} />
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
