import { formatQuantity, overDeliveries, parseQuantity } from "@haben/core";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { Field } from "../../../components/Field.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { PdfVorschau } from "../../../components/PdfVorschau.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { BillingStatus } from "../../../components/QuoteStatus.tsx";
import { formatDate } from "../../../lib/format.ts";
import { ERSTES_JAHR, LETZTES_JAHR } from "../../../lib/jahre.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useFokusNachSperre } from "../../../lib/use-fokus-nach-sperre.ts";
import { datumFehler, useSubmitCheck } from "../../../lib/use-submit-check.ts";
import reportStyles from "../../../styles/auswertungen.css?url";
import { finalizeDeliveryNoteDraft, getDeliveryNoteDetail, removeDeliveryNote, saveDeliveryNote } from "../../../server/functions/delivery-notes.ts";

/** Lieferschein zur Auftragsbestätigung (#2479): Entwurf mit Mengen je Position, festgeschrieben mit eigener Nummer */
export const Route = createFileRoute("/_app/lieferscheine/$id")({
  loader: ({ params }) => getDeliveryNoteDetail({ data: params.id }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.number ? `Lieferschein ${loaderData.number}` : "Lieferscheinentwurf"} · Haben` }],
    // Mengentabelle: Karten am Handy und Felder in der Tabelle (.stack-table, .report-table td input)
    links: [{ rel: "stylesheet", href: reportStyles }],
  }),
  component: DeliveryNotePage,
});

type Detail = Awaited<ReturnType<typeof getDeliveryNoteDetail>>;

function DeliveryNotePage() {
  const data = Route.useLoaderData();
  const pdf = `/api/dokument/lieferschein/${data.id}`;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/auftragsbestaetigungen/$id" params={{ id: data.confirmation.id }}>
              Auftragsbestätigung {data.confirmation.number}
            </Link>{" "}
            › Lieferschein
          </div>
          <div className="title-with-status">
            {/* Nach dem Festschreiben ersetzt die Seite das Formular; der Fokus geht auf die Überschrift mit der neuen Nummer */}
            <h1 id="lieferschein-titel" tabIndex={-1}>
              {data.number ? `Lieferschein ${data.number}` : "Lieferscheinentwurf"}
            </h1>
            <BillingStatus cancelled={false} final={data.status === "final"} />
          </div>
        </div>
        {data.status === "final" && (
          <div className="actions">
            <a className="btn" href={`${pdf}?download`}>
              PDF herunterladen
            </a>
          </div>
        )}
      </div>
      <div className="grid-main">
        {/* Der Entwurf setzt das PDF bei jedem Speichern neu; der Schlüssel lädt den Rahmen dann neu */}
        <PdfVorschau key={JSON.stringify(data)} src={pdf} title={`PDF des Lieferscheins ${data.number ?? "(Entwurf)"}`} />
        <div className="stack">
          {data.status === "draft" ? (
            <DraftForm data={data} />
          ) : (
            <section className="card" aria-labelledby="facts-heading">
              <h2 id="facts-heading">Angaben</h2>
              <dl className="facts">
                <dt>Kunde</dt>
                <dd>{data.confirmation.customer}</dd>
                <dt>Datum</dt>
                <dd>{formatDate(data.issueDate)}</dd>
                <dt>Lieferdatum</dt>
                <dd>{formatDate(data.deliveryDate)}</dd>
              </dl>
              <p className="small muted" style={{ margin: 0 }}>
                Festgeschrieben: Das PDF bleibt unverändert. Die Mengen zählen bei der Auftragsbestätigung als geliefert.
              </p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

type Feld = "issueDate" | "deliveryDate" | `q${number}`;

function DraftForm({ data }: { data: Detail }) {
  const router = useRouter();
  const navigate = useNavigate();
  const save = useServerFn(saveDeliveryNote);
  const remove = useServerFn(removeDeliveryNote);
  const finalize = useServerFn(finalizeDeliveryNoteDraft);
  const { busy, notice, run } = useAction();
  useFokusNachSperre(busy);
  const [issueDate, setIssueDate] = useState(data.issueDate);
  const [deliveryDate, setDeliveryDate] = useState(data.deliveryDate);
  const [note, setNote] = useState(data.note);
  const [mengen, setMengen] = useState(data.lines.map((line) => formatQuantity(line.quantity)));
  const [confirm, setConfirm] = useState<"delete" | "finalize" | null>(null);
  const min = `${ERSTES_JAHR}-01-01`;
  const max = `${LETZTES_JAHR}-12-31`;
  const parsed = mengen.map(parseQuantity);
  const errors = Object.fromEntries([
    ["issueDate", datumFehler(issueDate, min, max)],
    ["deliveryDate", datumFehler(deliveryDate, min, max)],
    ...parsed.map((q, i) => [`q${i}`, q === null ? "Menge als Zahl, etwa 2 oder 0,5." : null]),
  ]) as Record<Feld, string | null>;
  const check = useSubmitCheck<Feld>(errors);
  const draft = () => ({
    issueDate,
    deliveryDate,
    note,
    lines: data.lines.map((line, i) => ({ position: line.position, quantity: parsed[i] ?? 0 })),
  });

  const onSave = () =>
    check.check() &&
    run(async () => {
      await save({ data: { id: data.id, draft: draft() } });
      await router.invalidate();
    }, "Entwurf gespeichert.");
  const onFinalize = () =>
    run(async () => {
      setConfirm(null);
      await save({ data: { id: data.id, draft: draft() } });
      await finalize({ data: data.id });
      await router.invalidate();
      document.getElementById("lieferschein-titel")?.focus();
    });
  const onDelete = () =>
    run(async () => {
      setConfirm(null);
      await remove({ data: data.id });
      await navigate({ to: "/auftragsbestaetigungen/$id", params: { id: data.confirmation.id } });
    });

  return (
    <form
      ref={check.form}
      noValidate
      className="card"
      aria-label="Lieferscheinentwurf"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
    >
      <NoticeBanner notice={notice} />
      <fieldset className="fieldset-plain stack" disabled={busy}>
        <div className="form-grid">
          <Field label="Datum" error={check.error("issueDate")}>
            {(control) => <input {...control} type="date" min={min} max={max} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} required />}
          </Field>
          <Field label="Lieferdatum" error={check.error("deliveryDate")}>
            {(control) => (
              <input {...control} type="date" min={min} max={max} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} required />
            )}
          </Field>
        </div>
        <MengenTabelle lines={data.lines} mengen={mengen} setMengen={setMengen} error={(i) => check.error(`q${i}`)} />
        <MehrAlsOffen lines={data.lines} mengen={parsed} />
        <Field label="Hinweis auf dem Lieferschein (optional)">
          {(control) => <textarea {...control} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <div className="actions">
          <button type="button" className="btn btn-danger" onClick={() => setConfirm("delete")}>
            Entwurf löschen
          </button>
          <button type="submit" className="btn">
            Entwurf speichern
          </button>
          <button type="button" className="btn btn-primary" onClick={() => check.check() && setConfirm("finalize")}>
            Festschreiben
          </button>
        </div>
      </fieldset>
      <ConfirmDialog
        open={confirm === "finalize"}
        title="Lieferschein festschreiben?"
        confirmLabel="Festschreiben"
        facts={[
          { label: "Kunde", value: data.confirmation.customer },
          { label: "Lieferdatum", value: formatDate(deliveryDate) },
          ...data.lines
            .map((line, i) => ({ line, menge: parsed[i] ?? 0 }))
            .filter(({ menge }) => menge > 0)
            .map(({ line, menge }) => ({ label: `${line.position}. ${line.description}`, value: mengeMitEinheit(menge, line.unit) })),
        ]}
        onConfirm={() => void onFinalize()}
        onClose={() => setConfirm(null)}
      >
        Er bekommt die nächste Nummer und bleibt danach unverändert. Seine Mengen zählen dann als geliefert.
        {mehrAlsOffen(data.lines, parsed).length > 0 && " Bei mindestens einer Position ist das mehr als offen."}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "delete"}
        title="Entwurf löschen?"
        confirmLabel="Entwurf löschen"
        danger
        onConfirm={() => void onDelete()}
        onClose={() => setConfirm(null)}
      >
        Der Entwurf verschwindet, eine Nummer ist noch nicht vergeben.
      </ConfirmDialog>
    </form>
  );
}

type Line = Detail["lines"][number];

/** Mengen je Position der Auftragsbestätigung: bestellt, schon festgeschrieben geliefert und diese Lieferung */
function MengenTabelle({
  lines,
  mengen,
  setMengen,
  error: fehlerAn,
}: {
  lines: Line[];
  mengen: string[];
  setMengen: (mengen: string[]) => void;
  error: (index: number) => string | undefined;
}) {
  return (
    <table className="report-table stack-table" aria-label="Mengen je Position">
      <thead>
        <tr>
          <th scope="col" style={{ textAlign: "left" }}>
            Position
          </th>
          <th scope="col" className="num">
            Bestellt
          </th>
          <th scope="col" className="num">
            Geliefert
          </th>
          <th scope="col" className="num">
            Diese Lieferung
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, i) => {
          const error = fehlerAn(i);
          return (
            <tr key={line.position}>
              <th scope="row" style={{ textAlign: "left" }}>
                {line.position}. {line.description}
              </th>
              <td className="num" data-label="Bestellt">
                {mengeMitEinheit(line.ordered!, line.unit)}
              </td>
              <td className="num" data-label="Geliefert">
                {mengeMitEinheit(line.delivered!, line.unit)}
              </td>
              <td className="num" data-label="Diese Lieferung">
                <input
                  inputMode="decimal"
                  // Schmal genug, dass die Tabelle neben dem PDF in ihrer Karte bleibt
                  size={8}
                  aria-label={`Diese Lieferung Position ${line.position}`}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `menge-${i}-fehler` : undefined}
                  value={mengen[i]}
                  onChange={(e) => setMengen(mengen.map((m, j) => (j === i ? e.target.value : m)))}
                />
                {error && (
                  <span id={`menge-${i}-fehler`} className="field-error">
                    {error}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Menge mit Einheit, durch ein geschütztes Leerzeichen zusammengehalten */
const mengeMitEinheit = (menge: number, einheit: string) => `${formatQuantity(menge)}\u00a0${einheit}`;

/** Positionen, die mehr liefern als offen ist, mit ihrer Restmenge */
function mehrAlsOffen(lines: Line[], mengen: (number | null)[]) {
  return overDeliveries(lines.map((line, i) => ({ ...line, ordered: line.ordered!, delivered: line.delivered!, quantity: mengen[i] ?? 0 }))).map((m) => ({
    ...m,
    unit: lines.find((line) => line.position === m.position)!.unit,
  }));
}

/**
 * Hinweis, keine Sperre (#1572): mehr als offen geht, etwa ein Ersatzteil mehr. Die Live-Region steht immer da, damit
 * Screenreader den Hinweis ansagen, sobald er erscheint (WCAG 4.1.3).
 */
function MehrAlsOffen({ lines, mengen }: { lines: Line[]; mengen: (number | null)[] }) {
  const mehr = mehrAlsOffen(lines, mengen);
  return (
    <div role="status">
      {mehr.length > 0 && (
        <div className="banner banner-info">
          <Icon name="info" />
          <div>
            Mehr als offen, Festschreiben geht trotzdem:
            <ul className="banner-list">
              {mehr.map((m) => (
                <li key={m.position}>
                  Position {m.position} liefert {mengeMitEinheit(m.quantity, m.unit)}, offen sind {mengeMitEinheit(m.remainder, m.unit)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
