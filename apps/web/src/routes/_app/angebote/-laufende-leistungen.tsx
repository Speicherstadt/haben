import { formatCurrency, formatPercent, kuendigungsfristText, recurrenceLabel } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { SummenAngaben } from "../../../components/SummenAngaben.tsx";
import { weistSteuerAus } from "../../../lib/preis-worte.ts";
import type { Detail } from "./-finales-angebot.tsx";

/** Laufende Positionen eines festgeschriebenen Angebots (#4218): Summe je Intervall und die wiederkehrende Rechnung daraus */
export function RecurringCard({ data, canCreate }: { data: Detail; canCreate: boolean }) {
  const { quote, recurringTotals } = data;
  if (!quote.recurrence || !recurringTotals) return null;
  return (
    <section className="card" aria-labelledby="recurring-heading">
      <h2 id="recurring-heading">Laufende Leistungen</h2>
      <dl className="facts">
        <dt>Intervall</dt>
        <dd>{recurrenceLabel(quote.recurrence)}</dd>
        <SummenAngaben
          geld={(cents) => formatCurrency(cents, quote.currency)}
          steuerAusgewiesen={weistSteuerAus(quote.taxTreatment)}
          net={recurringTotals.net}
          steuern={recurringTotals.taxes.map(({ rate, tax }) => ({ label: `Umsatzsteuer ${formatPercent(rate)}`, tax }))}
          gross={recurringTotals.gross}
        />
        {quote.minTermMonths && (
          <>
            <dt>Mindestlaufzeit</dt>
            <dd>{quote.minTermMonths === 1 ? "1 Monat" : `${quote.minTermMonths} Monate`}</dd>
          </>
        )}
        {quote.noticePeriod && (
          <>
            <dt>Kündigungsfrist</dt>
            <dd>{kuendigungsfristText(quote.noticePeriod)}</dd>
          </>
        )}
      </dl>
      {quote.recurringId ? (
        <p style={{ margin: 0 }}>
          Angelegt als{" "}
          <Link to="/rechnungen/wiederkehrend/$id" params={{ id: quote.recurringId }}>
            wiederkehrende Rechnung
          </Link>
          .
        </p>
      ) : (
        canCreate && (
          <div className="actions">
            <Link className="btn" to="/rechnungen/wiederkehrend/neu" search={{ angebot: quote.id }}>
              Wiederkehrende Rechnung anlegen
            </Link>
          </div>
        )
      )}
    </section>
  );
}
