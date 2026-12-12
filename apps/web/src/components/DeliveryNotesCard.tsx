import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { newDeliveryNote } from "../server/functions/delivery-notes.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { BillingStatus } from "./QuoteStatus.tsx";

interface Note {
  id: string;
  number: string | null;
  issueDate: string;
  status: "draft" | "final";
  /** Storno oder Ersatz (#2711): Datum des Stornos bzw. Nummer des neueren Lieferscheins */
  cancelled: string | null;
  replacedBy: string | null;
  /** Nur beim Korrekturentwurf: der Lieferschein, den er beim Festschreiben ersetzt */
  replacesId: string | null;
  replacesNumber: string | null;
}

/**
 * Lieferscheine zu einer Auftragsbestätigung (#2479): jeder mit eigener Nummer, ein neuer schlägt die offenen Mengen vor.
 * Am Angebot ohne `confirmationId`: dort entstehen sie an der Bestätigung, die Karte nennt nur, was es gibt.
 */
export function DeliveryNotesCard({ notes, confirmationId, canCreate = false }: { notes: Note[]; confirmationId?: string; canCreate?: boolean }) {
  const navigate = useNavigate();
  const create = useServerFn(newDeliveryNote);
  const { busy, notice, run } = useAction();
  const onCreate = (id: string) =>
    run(async () => {
      const draft = await create({ data: id });
      await navigate({ to: "/lieferscheine/$id", params: { id: draft.id } });
    });
  return (
    <section className="card" aria-labelledby="delivery-notes-heading">
      <h2 id="delivery-notes-heading">Lieferscheine</h2>
      <NoticeBanner notice={notice} />
      {notes.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          {confirmationId
            ? "Noch kein Lieferschein. Ein neuer übernimmt die Positionen der Auftragsbestätigung mit der Menge, die noch offen ist."
            : "Noch kein Lieferschein. Lieferscheine legst du an der Auftragsbestätigung an."}
        </p>
      ) : (
        notes.map((note) => (
          <div key={note.id} className="history-row">
            <span style={{ minWidth: 0 }}>
              <Link to="/lieferscheine/$id" params={{ id: note.id }}>
                {note.number ? `Lieferschein ${note.number}` : note.replacesId ? "Lieferscheinkorrektur" : "Lieferschein ohne Nummer"}
              </Link>
              <span className="small muted" style={{ display: "block" }}>
                {formatDate(note.issueDate)}
                {note.cancelled && ` · storniert am ${formatDate(note.cancelled)}`}
                {note.replacedBy && ` · ersetzt durch ${note.replacedBy}`}
                {note.status === "draft" && note.replacesNumber && ` · Korrektur zu ${note.replacesNumber}`}
              </span>
            </span>
            <BillingStatus cancelled={note.cancelled !== null} replaced={note.replacedBy !== null} final={note.status === "final"} />
          </div>
        ))
      )}
      {confirmationId && canCreate && (
        <div className="actions">
          <button type="button" className="btn" onClick={() => void onCreate(confirmationId)} disabled={busy}>
            Lieferschein anlegen
          </button>
        </div>
      )}
    </section>
  );
}
