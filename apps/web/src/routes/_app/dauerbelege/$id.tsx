import { formatEuro } from "@haben/core";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { DauerbelegForm, type DauerbelegValues } from "../../../components/DauerbelegForm.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { dauerbelegFormData } from "../../../lib/dauerbeleg.ts";
import { formatDate, formatDateTime, formatSize } from "../../../lib/format.ts";
import { useAction } from "../../../lib/use-action.ts";
import { getDauerbelegDetail, saveDauerbeleg } from "../../../server/functions/dauerbelege.ts";
import { useDauerbelegKopf } from "./-dauerbeleg-kopf.tsx";
import { HistorieAngaben } from "./-historie.tsx";

export const Route = createFileRoute("/_app/dauerbelege/$id")({
  loader: ({ params }) => getDauerbelegDetail({ data: params.id }),
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.vorlage.name ?? "Dauerbeleg"} · Haben` }] }),
  component: DauerbelegDetailPage,
});

const STATUS_TEXT = {
  aktiv: "Aktiv: Haben legt zu jedem Termin einen Beleg zum Prüfen an.",
  pausiert: "Pausiert: Bis zum Fortsetzen entstehen keine Belege. Termine, die in die Pause fallen, legt Haben auch danach nicht an.",
  beendet: "Beendet: Es entstehen keine Belege mehr. Die angelegten bleiben, wie sie sind.",
} as const;

function DauerbelegDetailPage() {
  const { vorlage, belege, sevdesk, suppliers, categories, kleinunternehmer } = Route.useLoaderData();
  const { rechtsform } = Route.useRouteContext();
  const router = useRouter();
  const save = useServerFn(saveDauerbeleg);
  const { busy, notice, run } = useAction();
  // Das Formular meldet ungespeicherte Änderungen; Pausieren, Fortsetzen und Beenden fragen dann erst nach (#1805)
  const [dirty, setDirty] = useState(false);

  const initial: DauerbelegValues = {
    name: vorlage.name,
    supplierName: vorlage.supplierName,
    supplierUstId: vorlage.supplierUstId,
    supplierContactId: vorlage.supplierContactId,
    reference: vorlage.reference,
    category: vorlage.category,
    payment: vorlage.payment,
    amounts: vorlage.amounts.map((a) => ({ ...a, taxRate: a.taxRate as 1900 | 700 | 0 })),
    taxShown: vorlage.taxShown,
    kleinbetrag: vorlage.kleinbetrag,
    note: vorlage.note,
    recurrence: vorlage.recurrence,
    nextDate: vorlage.nextDate,
    endDate: vorlage.endDate,
    dueDays: vorlage.dueDays,
  };

  const { kopf, leiste } = useDauerbelegKopf({ vorlage, ohneBelege: belege.length === 0, dirty, busy, run });

  const seite = (
    <>
      {sevdesk && (
        <section className="card stack" aria-labelledby="sevdesk-heading">
          <h2 id="sevdesk-heading">Aus sevDesk übernommen</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Vorlage {sevdesk.id}. Prüfe die Angaben, bevor du fortsetzt; ein neuer Abruf ändert diesen Dauerbeleg nicht.
          </p>
          {sevdesk.hinweise.length > 0 && (
            <ul className="small" style={{ margin: 0 }}>
              {sevdesk.hinweise.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section className="card stack" aria-labelledby="vertrag-heading">
        <h2 id="vertrag-heading">Vertrag</h2>
        {vorlage.sha256 && vorlage.size !== null ? (
          <>
            <p style={{ margin: 0 }}>
              <a href={`/api/dauerbeleg/${vorlage.id}`} target="_blank" rel="noreferrer">
                {vorlage.filename}
              </a>{" "}
              <span className="small muted">
                {formatSize(vorlage.size)} · SHA-256 {vorlage.sha256.slice(0, 12)}…
              </span>
            </p>
            <p className="small muted" style={{ margin: 0 }}>
              Jeder Beleg nutzt die Datei, die bei seinem Anlegen hinterlegt war.
            </p>
          </>
        ) : (
          <p style={{ margin: 0 }}>Noch keine Datei. Lade den Vertrag oder die Dauerrechnung im Formular hoch, bevor du fortsetzt.</p>
        )}
      </section>
      <section className="card stack" aria-labelledby="belege-heading">
        <h2 id="belege-heading">Angelegte Belege</h2>
        {vorlage.lastRunAt && (
          <p className="small muted" style={{ margin: 0 }}>
            Zuletzt geprüft {formatDateTime(vorlage.lastRunAt)}
          </p>
        )}
        {belege.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Noch keine. {vorlage.status === "aktiv" ? `Der erste entsteht am ${formatDate(vorlage.nextDate)}.` : ""}
          </p>
        ) : (
          <div className="table">
            {belege.map((beleg) => (
              <Link key={beleg.id} to="/belege/$id" params={{ id: beleg.id }} className="table-row recurring-history-cols">
                <div className="small">{beleg.documentDate ? formatDate(beleg.documentDate) : "–"}</div>
                <HistorieAngaben {...beleg} />
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );

  return (
    <>
      {kopf}
      {vorlage.lastError && (
        <div className="banner" role="alert">
          {vorlage.lastError}
        </div>
      )}
      <NoticeBanner notice={notice} />
      <p className="small" style={{ margin: 0 }}>
        {STATUS_TEXT[vorlage.status]}
      </p>
      {vorlage.status === "beendet" ? (
        <div className="editor-grid serie-grid">
          <section className="card stack" aria-label="Dauerbeleg">
            <p style={{ margin: 0 }}>
              {vorlage.supplierName} · {formatEuro(vorlage.amounts.reduce((s, a) => s + a.net + a.tax, 0))} je Termin
            </p>
          </section>
          <div className="stack">{seite}</div>
        </div>
      ) : (
        <DauerbelegForm
          // Mit Millisekunden: String(Date) endet bei der Sekunde, zwei Aktionen in derselben Sekunde ließen das Formular stehen
          key={vorlage.updatedAt.toISOString()}
          initial={initial}
          suppliers={suppliers}
          categories={categories}
          kleinunternehmer={kleinunternehmer}
          rechtsform={rechtsform}
          isNew={false}
          withoutFile={!vorlage.sha256}
          anchorDay={vorlage.anchorDay}
          busy={busy}
          run={run}
          erfolg="Gespeichert. Die Änderung gilt für künftige Belege."
          seite={seite}
          onDirtyChange={setDirty}
          onSubmit={async (values, file) => {
            await save({ data: dauerbelegFormData(vorlage.id, values, file) });
            await router.invalidate({ sync: true });
          }}
        />
      )}
      {leiste}
    </>
  );
}
