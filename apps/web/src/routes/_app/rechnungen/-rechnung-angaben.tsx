import { belegartWorte, describeExchangeRate, formatEuro, gruppierteIban, kaeuferAnzeige, TAX_TREATMENTS } from "@haben/core";
import type { Buyer } from "@haben/dokumente";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { LockedAndArchived } from "../../../components/ArchiveStatus.tsx";
import { BuchungLinks } from "../../../components/Ledger.tsx";
import { formatDate } from "../../../lib/format.ts";
import { FORMAT_LABEL } from "../../../lib/invoice.ts";
import { legacySource } from "../../../lib/altbestand.ts";
import { useBereichAktiv } from "../../../lib/use-bereich.ts";
import type { useAction } from "../../../lib/use-action.ts";
import { invoiceFromQuote } from "../../../server/functions/quotes.ts";
import type { Detail } from "./-rechnung-daten.ts";

type Action = Pick<ReturnType<typeof useAction>, "busy" | "run">;

/** Zeile „Schlussrechnung“ der Abschlagsrechnung: die vorhandene oder der Weg zu einer neuen */
function Schlussrechnung({ data, cancelled, action }: { data: Detail; cancelled: Detail["correctedBy"][number] | undefined; action: Action }) {
  const schreiben = useBereichAktiv("rechnungserstellung");
  const navigate = useNavigate();
  const toInvoice = useServerFn(invoiceFromQuote);
  const { fromQuote } = data;
  const ausAngebot = (quoteId: string) =>
    action.run(async () => {
      const created = await toInvoice({ data: { id: quoteId, variant: "schluss" } });
      await navigate({ to: "/rechnungen/$id", params: { id: created.id } });
    });
  return (
    <>
      <dt>Schlussrechnung</dt>
      <dd>
        {data.deductedIn.length > 0 ? (
          data.deductedIn.map((d) => (
            <Link key={d.id} to="/rechnungen/$id" params={{ id: d.id }}>
              {d.number ?? "Entwurf"}
            </Link>
          ))
        ) : cancelled || !schreiben || !data.abziehbar ? (
          "–"
        ) : fromQuote ? (
          // Wie im Angebot (#4495): Positionen, Rabatte, Texte und Währung kommen aus dem Angebot
          <button type="button" className="link-button" disabled={action.busy} onClick={() => void ausAngebot(fromQuote.id)}>
            Schlussrechnung erstellen
          </button>
        ) : (
          <Link to="/rechnungen/neu" search={{ schluss: data.invoice.id }}>
            Schlussrechnung erstellen
          </Link>
        )}
      </dd>
    </>
  );
}

/** Angaben einer festgeschriebenen Rechnung: Kunde, Daten, Beträge, Bezüge und Archiv */
export function RechnungAngaben({ data, cancelled, action }: { data: Detail; cancelled: Detail["correctedBy"][number] | undefined; action: Action }) {
  const { invoice, corrects } = data;
  const { factoring } = invoice;
  const buyer = invoice.buyer as Buyer | null;
  const kaution = data.lines.reduce((summe, line) => summe + (line.kaution ? line.net : 0), 0);
  return (
    <section className="card" aria-labelledby="facts-heading">
      <h2 id="facts-heading">Angaben</h2>
      <dl className="facts">
        <dt>Kunde</dt>
        <dd>{kaeuferAnzeige(buyer) || "–"}</dd>
        <dt>{belegartWorte(invoice.documentType).datum}</dt>
        <dd>{formatDate(invoice.issueDate)}</dd>
        {invoice.kind === "rechnung" &&
          (invoice.paymentMethod === "bereits_bezahlt" && invoice.paidOn ? (
            <>
              <dt>Bezahlt am</dt>
              <dd>{formatDate(invoice.paidOn)}</dd>
              <dt>Bezahlt über</dt>
              <dd>{invoice.paidVia}</dd>
            </>
          ) : (
            <>
              {/* Mit Raten (#4065) gelten deren Termine, sie stehen in der Karte „Ratenzahlung“ */}
              <dt>{data.statusFacts?.raten ? "Fällig laut Rechnung" : "Fällig"}</dt>
              <dd>{formatDate(invoice.dueDate)}</dd>
            </>
          ))}
        {factoring && (
          <>
            <dt style={{ maxWidth: "12em" }}>Abweichender Zahlungsempfänger</dt>
            <dd style={{ overflowWrap: "anywhere" }}>{factoring.name}</dd>
            <dt>IBAN</dt>
            <dd className="mono">{gruppierteIban(factoring.iban)}</dd>
            {factoring.accountHolder && (
              <>
                <dt>Kontoinhaber</dt>
                <dd style={{ overflowWrap: "anywhere" }}>{factoring.accountHolder}</dd>
              </>
            )}
          </>
        )}
        <dt>Netto</dt>
        <dd className="amount">{formatEuro(invoice.net)}</dd>
        <dt>Umsatzsteuer</dt>
        <dd className="amount">{formatEuro(invoice.tax)}</dd>
        {kaution !== 0 && (
          <>
            <dt>Kaution (ohne Umsatzsteuer)</dt>
            <dd className="amount">{formatEuro(kaution)}</dd>
          </>
        )}
        <dt>Brutto</dt>
        <dd className="amount" style={{ fontWeight: 600 }}>
          {formatEuro(invoice.gross)}
        </dd>
        {invoice.currency !== "EUR" && (
          <>
            <dt>Währung</dt>
            <dd>
              Rechnung in {invoice.currency}; Beträge oben in Euro, gebucht mit{" "}
              {invoice.exchangeRate ? describeExchangeRate(invoice.currency, invoice.exchangeRate, invoice.exchangeRateSource, invoice.exchangeRateDate) : "–"}
            </dd>
          </>
        )}
        {invoice.priceMode === "brutto" && (
          <>
            <dt>Preise</dt>
            <dd>brutto, inklusive Umsatzsteuer</dd>
          </>
        )}
        <dt>Format</dt>
        <dd>
          {data.importSource
            ? `Original aus ${legacySource(data.importSource.source, data.importSource.sourceName).name}`
            : invoice.lexofficeVoucherId
              ? "Übernommenes Original"
              : FORMAT_LABEL[invoice.format]}
        </dd>
        {/* Die Standardbehandlung wird nicht eigens genannt */}
        {invoice.taxTreatment !== "regulaer" && (
          <>
            <dt>Umsatzsteuer</dt>
            <dd>{TAX_TREATMENTS[invoice.taxTreatment].kurz}</dd>
          </>
        )}
        <LockedAndArchived lockedAt={invoice.lockedAt} ablage={data.ablage} />
        {data.buchungen.length > 0 && (
          <>
            <dt>Im Journal</dt>
            <dd>
              <BuchungLinks buchungen={data.buchungen} />
            </dd>
          </>
        )}
        {data.deducts.length > 0 && (
          <>
            <dt>Abgezogen</dt>
            <dd>
              {data.deducts.map((d, i) => (
                <span key={d.id}>
                  {i > 0 && ", "}
                  <Link to="/rechnungen/$id" params={{ id: d.id }}>
                    {d.number}
                  </Link>
                </span>
              ))}
            </dd>
          </>
        )}
        {invoice.variant === "abschlag" && <Schlussrechnung data={data} cancelled={cancelled} action={action} />}
        {data.fromQuote && (
          <>
            <dt>{invoice.variant ? "Zum Angebot" : "Aus Angebot"}</dt>
            <dd>
              <Link to="/angebote/$id" params={{ id: data.fromQuote.id }}>
                {data.fromQuote.number}
              </Link>
            </dd>
          </>
        )}
        {data.archivedReference && (
          <>
            <dt>Bezieht sich auf</dt>
            <dd>
              <Link to="/archiv/beleg/$id" params={{ id: data.archivedReference.id }}>
                Rechnung {data.archivedReference.number}
              </Link>{" "}
              <span className="muted">im Archiv</span>
            </dd>
          </>
        )}
        {corrects && (
          <>
            <dt>Bezieht sich auf</dt>
            <dd>
              <Link to="/rechnungen/$id" params={{ id: corrects.id }}>
                {belegartWorte(corrects.documentType).wort} {corrects.number}
              </Link>
            </dd>
          </>
        )}
      </dl>
      <p className="small muted" style={{ margin: 0, overflowWrap: "anywhere" }}>
        SHA-256 {invoice.xmlFileSha256 ? "XML" : "PDF"} {(invoice.xmlFileSha256 ?? invoice.pdfSha256)?.slice(0, 16)}…
      </p>
    </section>
  );
}
