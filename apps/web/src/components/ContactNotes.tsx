import { useLocation, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { nachPruefung } from "../lib/felder-pruefen.ts";
import { formatDate, formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { deleteContactNoteFn, type getContactNotes, saveContactNote } from "../server/functions/contact-notes.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Field } from "./Field.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { TrimmedList } from "./TrimmedList.tsx";
import { VerlassenNachfragen } from "./VerlassenNachfragen.tsx";

export type ContactNoteRow = Awaited<ReturnType<typeof getContactNotes>>["notes"][number];

/** Anker des Abschnitts; ein Treffer der Schnellsuche in einer Notiz öffnet ihn darüber (lib/befehlspalette.ts) */
export const NOTIZEN_ANKER = "notizen";

/** Höchstens so viele Zeichen je Notiz, wie der Server annimmt (MAX_NOTE_LENGTH in contact-notes.ts) */
const MAX_LENGTH = 10_000;

const herkunft = (note: ContactNoteRow) =>
  note.source ? `aus ${note.source === "sevdesk" ? "sevDesk" : "einem Umzug"}` : (note.createdByName ?? "früherer Zugang");

/**
 * Notizen am Kontakt (#2378), eingeklappt: schreiben, ändern, löschen, die neueste zuerst. Ohne Datum zur Erinnerung, das
 * wäre eine Aufgabe. Der Verlauf aus Rechnungen und Belegen kommt als eigener Schritt dazu.
 */
export function ContactNotes({ contactId, notes }: { contactId: string; notes: ContactNoteRow[] }) {
  const router = useRouter();
  const save = useServerFn(saveContactNote);
  const remove = useServerFn(deleteContactNoteFn);
  const { busy, notice, setNotice, run } = useAction();
  const hash = useLocation({ select: (location) => location.hash });
  const [offen, setOffen] = useState(false);
  const [text, setText] = useState("");
  const [aendern, setAendern] = useState<ContactNoteRow | null>(null);
  const [loeschen, setLoeschen] = useState<ContactNoteRow | null>(null);
  // Der Formulardialog verschwindet aus dem Dokument, ohne den Fokus zurückzugeben: zurück auf „Ändern“ (WCAG 2.4.3)
  const ausloeser = useRef<HTMLButtonElement>(null);
  // Erst nach dem Laden im Browser: Der Server kennt den Anker nicht
  useEffect(() => {
    if (hash === NOTIZEN_ANKER) setOffen(true);
  }, [hash]);

  function anlegen(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      await save({ data: { contactId, text } });
      setText("");
      // sync: erst die neue Liste, dann gibt busy die Knöpfe frei
      await router.invalidate({ sync: true });
      // Der gesperrte Knopf hat den Fokus verloren, er geht auf die Meldung
    }).then((ok) => ok && setNotice({ tone: "ok", text: "Notiz gespeichert.", fokus: true }));
  }

  function entfernen(note: ContactNoteRow) {
    void run(async () => {
      await remove({ data: { id: note.id } });
      await router.invalidate({ sync: true });
      // Die Zeile mit dem Knopf ist weg, der Fokus geht auf die Meldung
    }).then((ok) => ok && setNotice({ tone: "ok", text: "Notiz gelöscht.", fokus: true }));
  }

  function aendernZu() {
    setAendern(null);
    requestAnimationFrame(() => ausloeser.current?.focus());
  }

  return (
    <EinklappAbschnitt id={NOTIZEN_ANKER} titel="Notizen und Verlauf" kurz={zusammenfassung(notes)} offen={offen} onOffen={setOffen} ebene={2}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          Was sonst in keinem Feld steht, etwa Absprachen. Notizen stehen auf keinem Beleg, und die Steuerberatung sieht sie nicht. Frühere Fassungen bleiben im
          Änderungsprotokoll.
        </p>
        <NoticeBanner notice={notice} />
        <VerlassenNachfragen geaendert={text.trim() !== ""} />
        <form noValidate className="stack" onSubmit={nachPruefung(anlegen)} aria-label="Neue Notiz">
          <Field label="Neue Notiz">
            {(control) => <textarea {...control} name="text" required rows={3} maxLength={MAX_LENGTH} value={text} onChange={(e) => setText(e.target.value)} />}
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Notiz speichern
            </button>
          </div>
        </form>
        {notes.length > 0 && (
          <div>
            <TrimmedList
              items={notes}
              noun="Notizen"
              title="Notizen"
              renderItem={(note) => (
                <NotizZeile
                  key={note.id}
                  note={note}
                  busy={busy}
                  onAendern={(knopf) => {
                    ausloeser.current = knopf;
                    setAendern(note);
                  }}
                  onLoeschen={() => setLoeschen(note)}
                />
              )}
            />
          </div>
        )}
      </div>
      <FormDialog open={aendern !== null} title="Notiz ändern" onClose={aendernZu}>
        {aendern && <NotizFormular key={aendern.id} contactId={contactId} note={aendern} onClose={aendernZu} />}
      </FormDialog>
      <ConfirmDialog
        open={loeschen !== null}
        title="Notiz löschen?"
        confirmLabel="Löschen"
        danger
        onConfirm={() => loeschen && entfernen(loeschen)}
        onClose={() => setLoeschen(null)}
      >
        <p>{loeschen && `Die Notiz vom ${formatDateTime(loeschen.createdAt)} verschwindet vom Kontakt. Ihr letzter Stand bleibt im Änderungsprotokoll.`}</p>
      </ConfirmDialog>
    </EinklappAbschnitt>
  );
}

function zusammenfassung(notes: ContactNoteRow[]): string {
  if (!notes[0]) return "Noch keine Notiz";
  return `${notes.length === 1 ? "1 Notiz" : `${notes.length} Notizen`}, zuletzt ${formatDate(notes[0].createdAt)}`;
}

/** Eine Notiz: Zeit und Autor, darunter der Text mit seinen Umbrüchen */
function NotizZeile({
  note,
  busy,
  onAendern,
  onLoeschen,
}: {
  note: ContactNoteRow;
  busy: boolean;
  onAendern: (knopf: HTMLButtonElement) => void;
  onLoeschen: () => void;
}) {
  const wann = formatDateTime(note.createdAt);
  return (
    <div className="history-row stack" style={{ alignItems: "stretch", gap: 4 }}>
      <span className="small muted">
        {`${wann} · ${herkunft(note)}`}
        {note.updatedAt && ` · geändert ${formatDateTime(note.updatedAt)}${note.updatedByName ? ` von ${note.updatedByName}` : ""}`}
      </span>
      <p style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{note.text}</p>
      <div className="actions" style={{ marginTop: 4 }}>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={(event) => onAendern(event.currentTarget)}
          aria-label={`Notiz vom ${wann} ändern`}
        >
          Ändern
        </button>
        <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={onLoeschen} aria-label={`Notiz vom ${wann} löschen`}>
          Löschen
        </button>
      </div>
    </div>
  );
}

/** Ändern im Dialog: Die Zeile kann selbst in einem Dialog stehen („Alle 24 Notizen“), ein Formular darin wäre verschachtelt */
function NotizFormular({ contactId, note, onClose }: { contactId: string; note: ContactNoteRow; onClose: () => void }) {
  const router = useRouter();
  const save = useServerFn(saveContactNote);
  const { busy, notice, run } = useAction();
  const [text, setText] = useState(note.text);
  function speichern(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      await save({ data: { contactId, id: note.id, text } });
      await router.invalidate({ sync: true });
    }).then((ok) => ok && onClose());
  }
  return (
    <form noValidate className="stack" onSubmit={nachPruefung(speichern)}>
      <NoticeBanner notice={notice} />
      <Field label="Notiz">
        {(control) => <textarea {...control} name="text" required rows={8} maxLength={MAX_LENGTH} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Speichern
        </button>
      </div>
    </form>
  );
}
