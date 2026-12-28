import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { formatDate } from "../lib/format.ts";
import { rechargeAmount, rechargeTitle } from "../lib/weiterberechnung.ts";
import type { getInvoiceDetail } from "../server/functions/invoices.ts";

type Recharges = Awaited<ReturnType<typeof getInvoiceDetail>>["recharges"];

/**
 * Enthaltene Weiterberechnungen an der Rechnung (#1519), nur in Haben: woher ein Posten kommt, mit Link zum Beleg. Der Kunde
 * sieht auf der Rechnung weder Lieferant noch Kostenanteil.
 */
export function InvoiceRecharges({ recharges }: { recharges: Recharges }) {
  if (recharges.length === 0) return null;
  return (
    <section className="card" aria-label="Enthaltene Weiterberechnungen">
      <h2>Enthaltene Weiterberechnungen</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Diese Posten kommen aus Belegen. Das steht nur in Haben; auf der Rechnung sieht der Kunde weder Lieferant noch Kostenanteil.
      </p>
      <div>
        {recharges.map((r) => (
          <div key={r.id} className="history-row">
            <div style={{ minWidth: 0, flex: "1 1 260px", overflowWrap: "anywhere" }}>
              <div>{rechargeTitle(r)}</div>
              <div className="small muted">
                Beleg{" "}
                <Link to="/belege/$id" params={{ id: r.documentId }}>
                  {[r.supplierName || "ohne Lieferant", r.documentNumber].filter(Boolean).join(", ")}
                </Link>
                {r.documentDate && ` vom ${formatDate(r.documentDate)}`}
              </div>
            </div>
            <div className="small muted">
              Kostenanteil <span className="amount">{formatEuro(r.costCents)}</span> · Verkaufspreis{" "}
              <span className="amount">{formatEuro(rechargeAmount(r))}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
