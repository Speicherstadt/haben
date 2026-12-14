import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type ReactNode, useState } from "react";
import { ActionBar } from "../../../components/ActionBar.tsx";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { DatumFeld } from "../../../components/DatumFeld.tsx";
import { EditorHeaderGrid } from "../../../components/EditorHeaderGrid.tsx";
import { Field } from "../../../components/Field.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "../../../components/MoreActionsMenu.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { PdfVorschau } from "../../../components/PdfVorschau.tsx";
import { BillingStatus } from "../../../components/QuoteStatus.tsx";
import { ERSTES_DATUM, LETZTES_DATUM } from "../../../lib/jahre.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useFokusNachSperre } from "../../../lib/use-fokus-nach-sperre.ts";
import { datumFehler } from "../../../lib/use-submit-check.ts";
import { finalizeDeliveryNoteDraft, type getDeliveryNoteDetail, removeDeliveryNote } from "../../../server/functions/delivery-notes.ts";
import { KorrekturHinweis } from "./-lieferschein-korrigieren.tsx";

/*
 * Rahmen beider Lieferschein-Entwürfe (#3119), zur Auftragsbestätigung ($id.tsx) und frei (#390, -freier-entwurf.tsx), nach
 * dem Muster der Beleg-Editoren (DESIGN.md, #355): Speichern, Festschreiben und ⋯ mit „Entwurf löschen“ im Seitenkopf, unter
 * 861 px in der Leiste unten; Karte „Lieferscheindaten“ mit Empfänger, Datum, Lieferdatum und Lieferanschrift, Karte
 * „Positionen“ mit dem Hinweis auf dem Lieferschein; daneben das PDF des gespeicherten Stands. Empfänger, Lieferanschrift
 * und Positionen bringt der Entwurf mit, alles andere steht nur hier.
 */

type Detail = Awaited<ReturnType<typeof getDeliveryNoteDetail>>;
type HeaderKey = "issueDate" | "deliveryDate";

const FORM_ID = "lieferschein-entwurf";
const FINALIZE_HINT = "Danach nicht mehr änderbar, Haben vergibt die Nummer";
const FINALIZE_HINT_ID = "lieferschein-festschreiben-hinweis";

/** Datum, Lieferdatum und Hinweis, in beiden Entwürfen gleich */
export function useDraftHeader(data: Detail) {
  const [issueDate, setIssueDate] = useState(data.issueDate);
  const [deliveryDate, setDeliveryDate] = useState(data.deliveryDate);
  const [note, setNote] = useState(data.note);
  return {
    ...{ issueDate, setIssueDate, deliveryDate, setDeliveryDate, note, setNote },
    errors: {
      issueDate: datumFehler(issueDate, ERSTES_DATUM, LETZTES_DATUM),
      deliveryDate: datumFehler(deliveryDate, ERSTES_DATUM, LETZTES_DATUM),
    } satisfies Record<HeaderKey, string | null>,
    values: () => ({ issueDate, deliveryDate, note }),
  };
}

export type DraftHeader = ReturnType<typeof useDraftHeader>;

export const deliveryNoteTitle = (data: Detail) =>
  data.number ? `Lieferschein ${data.number}` : data.replaces ? "Lieferscheinkorrektur" : "Lieferscheinentwurf";

/** Seitenkopf jedes Lieferscheins: Bezug, Titel mit Status, rechts die Aktionen */
export function DeliveryNoteHead({ data, actions }: { data: Detail; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">
          {data.confirmation ? (
            <>
              <Link to="/auftragsbestaetigungen/$id" params={{ id: data.confirmation.id }}>
                Auftragsbestätigung {data.confirmation.number}
              </Link>{" "}
              › Lieferschein
            </>
          ) : data.invoice ? (
            <>
              <Link to="/rechnungen/$id" params={{ id: data.invoice.id }}>
                Rechnung {data.invoice.number}
              </Link>{" "}
              › Lieferschein
            </>
          ) : (
            // Freier Lieferschein ohne Auftragsbestätigung (#390)
            <Link to="/lieferscheine">Lieferscheine</Link>
          )}
        </div>
        <div className="title-with-status">
          {/* Nach dem Festschreiben ersetzt die Seite das Formular; der Fokus geht auf die Überschrift mit der neuen Nummer */}
          <h1 id="lieferschein-titel" tabIndex={-1}>
            {deliveryNoteTitle(data)}
          </h1>
          <BillingStatus
            cancelled={data.status === "final" && data.cancelled !== null}
            replaced={data.status === "final" && data.replacedBy !== null}
            final={data.status === "final"}
          />
        </div>
      </div>
      {actions && <div className="actions editor-actions">{actions}</div>}
    </div>
  );
}

/** PDF des Lieferscheins; der Entwurf setzt es bei jedem Speichern neu, der Schlüssel lädt den Rahmen dann neu */
export function DeliveryNotePdf({ data }: { data: Detail }) {
  // Der freie Entwurf hat ohne Empfänger noch kein PDF
  if (data.status === "draft" && data.freeChoices && !data.contactId && !data.recipient) {
    return (
      <section className="card" aria-label="PDF des Lieferscheins (Entwurf)">
        <p className="muted" style={{ margin: 0 }}>
          Das PDF erscheint, sobald der Entwurf mit Empfänger gespeichert ist.
        </p>
      </section>
    );
  }
  return <PdfVorschau key={JSON.stringify(data)} src={`/api/dokument/lieferschein/${data.id}`} title={`PDF des Lieferscheins ${data.number ?? "(Entwurf)"}`} />;
}

type Check<K extends string> = {
  form: (element: HTMLElement | null) => void;
  error: (key: K) => string | undefined;
  check: (ohne?: readonly K[]) => boolean;
};

export function DraftFrame<K extends string>(props: {
  data: Detail;
  header: DraftHeader;
  check: Check<K | HeaderKey>;
  /** Was erst das Festschreiben braucht, nicht das Speichern (freier Entwurf ohne Empfänger) */
  finalizeOnly?: readonly K[];
  /** Speichert den ganzen Entwurf, auch vor dem Festschreiben */
  save: () => Promise<unknown>;
  /** Wohin es nach dem Löschen geht */
  afterDelete: () => Promise<unknown>;
  /** Empfänger vor Datum und Lieferdatum, als Felder im Raster der Karte */
  recipient?: ReactNode;
  deliveryAddress: ReactNode;
  lines: ReactNode;
  /** Angaben und Text der Rückfrage vor dem Festschreiben */
  finalizeFacts: { label: string; value: string }[];
  finalizeText: ReactNode;
  /** Was das Festschreiben einer Korrektur sonst noch tut */
  correctionSuffix?: string;
}) {
  const { data, header, check } = props;
  const router = useRouter();
  const remove = useServerFn(removeDeliveryNote);
  const finalize = useServerFn(finalizeDeliveryNoteDraft);
  const { busy, notice, run } = useAction();
  useFokusNachSperre(busy);
  const [confirm, setConfirm] = useState<"delete" | "finalize" | null>(null);

  const onSave = () =>
    check.check(props.finalizeOnly) &&
    run(async () => {
      await props.save();
      await router.invalidate();
    }, "Entwurf gespeichert.");
  const onFinalize = () =>
    run(async () => {
      setConfirm(null);
      await props.save();
      await finalize({ data: data.id });
      await router.invalidate();
      document.getElementById("lieferschein-titel")?.focus();
    });
  const onDelete = () =>
    run(async () => {
      setConfirm(null);
      await remove({ data: data.id });
      await props.afterDelete();
    });

  const menu: ActionMenuItem[] = [{ key: "loeschen", label: "Entwurf löschen", danger: true, disabled: busy, onSelect: () => setConfirm("delete") }];
  const saveButton = (
    <button type="submit" form={FORM_ID} className="btn" disabled={busy}>
      Entwurf speichern
    </button>
  );
  const finalizeButton = (
    <button
      type="button"
      className="btn btn-primary"
      title={FINALIZE_HINT}
      aria-describedby={FINALIZE_HINT_ID}
      disabled={busy}
      onClick={() => check.check() && setConfirm("finalize")}
    >
      Festschreiben
    </button>
  );

  return (
    <>
      <DeliveryNoteHead
        data={data}
        actions={
          <>
            {saveButton}
            {finalizeButton}
            <MoreActionsMenu items={menu} />
          </>
        }
      />
      <span id={FINALIZE_HINT_ID} className="visually-hidden">
        {FINALIZE_HINT}
      </span>
      <div className="grid-main">
        <form
          id={FORM_ID}
          ref={check.form}
          noValidate
          className="stack"
          aria-label="Lieferscheinentwurf"
          onSubmit={(e) => {
            e.preventDefault();
            void onSave();
          }}
        >
          <NoticeBanner notice={notice} />
          {data.replaces && <KorrekturHinweis replaces={data.replaces} zusatz={props.correctionSuffix} />}
          <fieldset className="fieldset-plain stack" disabled={busy}>
            <section className="card" aria-labelledby="lieferscheindaten">
              <h2 id="lieferscheindaten">Lieferscheindaten</h2>
              <EditorHeaderGrid>
                {props.recipient}
                <Field className="ek-halb" label="Datum" error={check.error("issueDate")}>
                  {(control) => (
                    <DatumFeld {...control} min={ERSTES_DATUM} max={LETZTES_DATUM} value={header.issueDate} onChange={header.setIssueDate} required />
                  )}
                </Field>
                <Field className="ek-halb" label="Lieferdatum" error={check.error("deliveryDate")}>
                  {(control) => (
                    <DatumFeld {...control} min={ERSTES_DATUM} max={LETZTES_DATUM} value={header.deliveryDate} onChange={header.setDeliveryDate} required />
                  )}
                </Field>
                {props.deliveryAddress}
              </EditorHeaderGrid>
            </section>
            <section className="card" aria-labelledby="lieferschein-positionen">
              <h2 id="lieferschein-positionen">Positionen</h2>
              {props.lines}
              <Field label="Hinweis auf dem Lieferschein (optional)">
                {(control) => <textarea {...control} rows={3} value={header.note} onChange={(e) => header.setNote(e.target.value)} />}
              </Field>
            </section>
          </fieldset>
        </form>
        <DeliveryNotePdf data={data} />
      </div>
      <ConfirmDialog
        open={confirm === "finalize"}
        title="Lieferschein festschreiben?"
        confirmLabel="Festschreiben"
        facts={props.finalizeFacts}
        onConfirm={() => void onFinalize()}
        onClose={() => setConfirm(null)}
      >
        Er bekommt die nächste Nummer und bleibt danach unverändert. {props.finalizeText}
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
      {/* Am Handy: ⋯ links wie am Beleg, die Hauptaktion rechts */}
      <ActionBar>
        <MoreActionsMenu items={menu} />
        {saveButton}
        {finalizeButton}
      </ActionBar>
    </>
  );
}
