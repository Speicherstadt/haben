import { useRouter } from "@tanstack/react-router";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import { FELD_GUELTIG, nachPruefung } from "../lib/felder-pruefen.ts";
import { formatDate, formatSize } from "../lib/format.ts";
import { type Notice, useAction } from "../lib/use-action.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import type { Unterlage, UnterlageEingabe } from "../server/modules/unterlagen/index.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { FilePicker } from "./FilePicker.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NewTabLink } from "./NewTabLink.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { TrimmedList } from "./TrimmedList.tsx";

/** Höchstens so viele Zeichen, wie der Server annimmt (unterlageSchema im Modul unterlagen) */
const MAX_LABEL = 200;

/** Vorschlag für die Bezeichnung: der Dateiname ohne Endung */
export const labelFromFilename = (filename: string) =>
  filename
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .trim()
    .slice(0, MAX_LABEL);

interface UnterlagenCardProps {
  files: Unterlage[];
  today: string;
  /** Über der Liste: was hier hineingehört und wer es sieht */
  einleitung: string;
  /** Hinweis am Feld „Bezeichnung“ mit zwei Beispielen */
  beispiele: string;
  /** Adresse der Dateien ohne ID, etwa /api/unterlage */
  adresse: string;
  /** Bekommt Datei, Bezeichnung und Datum aus dem Formular */
  upload: (form: FormData) => Promise<unknown>;
  save: (id: string, input: UnterlageEingabe) => Promise<{ found: boolean }>;
  remove: (id: string) => Promise<{ found: boolean }>;
}

/** Welcher Dialog offen ist und wo die Meldung steht */
function useUnterlagenKarte(remove: UnterlagenCardProps["remove"]) {
  const router = useRouter();
  const { busy, notice, setNotice, run } = useAction();
  /** Neu hochladen oder eine ändern; null = Dialog zu */
  const [editing, setEditing] = useState<Unterlage | "neu" | null>(null);
  // Scheitert das Löschen, steht der Grund an der Unterlage: Oben läge er hinter dem Dialog „Alle n Unterlagen“
  const [errorAt, setErrorAt] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  function open(target: Unterlage | "neu") {
    setErrorAt(null);
    setNotice(null);
    setEditing(target);
  }

  function close() {
    setEditing(null);
    // Den Fokus gibt der Dialog an seinen Auslöser zurück. Mit einem neuen Datum kann die Zeile hinter „n weitere“ gerutscht
    // sein, ihr alter Knopf ist dann weg (WCAG 2.4.3)
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) addButton.current?.focus();
    });
  }

  function onDelete(file: Unterlage) {
    // Vor dem Aufruf: Die Meldung steht sonst erst oben, und die Seite springt
    setErrorAt(file.id);
    void run(async () => {
      const { found } = await remove(file.id);
      await router.invalidate({ sync: true });
      // Die Zeile mit dem Knopf ist weg, der Fokus geht auf die Meldung
      setErrorAt(null);
      setNotice({ tone: "ok", text: `Unterlage „${file.label}“ ${found ? "gelöscht" : "war schon gelöscht"}.`, fokus: true });
    });
  }

  return { busy, notice, setNotice, errorAt, editing, addButton, open, close, onDelete };
}

/**
 * Unterlagen am Kontakt (#4066) oder Darlehen (#325): hochladen, ansehen, herunterladen, umbenennen, löschen, die mit dem
 * jüngsten Datum zuerst. Löschen weist auf die Aufbewahrung hin, sperrt aber nicht.
 */
export function UnterlagenCard({ files, today, einleitung, beispiele, adresse, upload, save, remove }: UnterlagenCardProps) {
  const { busy, notice, setNotice, errorAt, editing, addButton, open, close, onDelete } = useUnterlagenKarte(remove);
  const [deleting, setDeleting] = useState<Unterlage | null>(null);

  return (
    <section className="card" aria-labelledby="unterlagen-heading">
      <h2 id="unterlagen-heading">Unterlagen</h2>
      <p className="small muted" style={{ margin: 0 }}>
        {einleitung}
      </p>
      {errorAt === null && <NoticeBanner notice={notice} />}
      {files.length > 0 ? (
        <div>
          <TrimmedList
            items={files}
            noun="Unterlagen"
            title="Unterlagen"
            notice={errorAt === null ? notice : null}
            renderItem={(file) => (
              <FileRow
                key={file.id}
                file={file}
                href={`${adresse}/${file.id}`}
                busy={busy}
                error={errorAt === file.id ? notice : null}
                onEdit={() => open(file)}
                onDelete={() => setDeleting(file)}
              />
            )}
          />
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Noch keine Unterlage.
        </p>
      )}
      <div className="actions">
        <button ref={addButton} type="button" className="btn" disabled={busy} onClick={() => open("neu")}>
          Unterlage hinzufügen
        </button>
      </div>
      {editing !== null && (
        <FileDialog
          key={editing === "neu" ? "neu" : editing.id}
          file={editing === "neu" ? null : editing}
          today={today}
          beispiele={beispiele}
          upload={upload}
          save={save}
          onClose={close}
          onDone={setNotice}
        />
      )}
      <DeleteDialog file={deleting} onDelete={onDelete} onClose={() => setDeleting(null)} />
    </section>
  );
}

interface DeleteDialogProps {
  /** null = Dialog zu */
  file: Unterlage | null;
  onDelete: (file: Unterlage) => void;
  onClose: () => void;
}

/** Rückfrage vor dem Löschen mit dem Hinweis auf die Aufbewahrung */
function DeleteDialog({ file, onDelete, onClose }: DeleteDialogProps) {
  return (
    <ConfirmDialog
      open={file !== null}
      title={file ? `Unterlage „${file.label}“ löschen?` : "Unterlage löschen?"}
      confirmLabel="Löschen"
      danger
      onConfirm={() => file && onDelete(file)}
      onClose={onClose}
    >
      <p>Haben entfernt die Datei. In älteren Backups bleibt sie, bis diese ablaufen; Bezeichnung und Dateiname bleiben im Änderungsprotokoll.</p>
      <p>
        Für Verträge und Geschäftsbriefe gelten mindestens sechs Jahre Aufbewahrung ab Jahresende, für Buchungsbelege acht, und länger, solange sie für eine
        offene Steuer zählen (§ 147 AO). Haben prüft das hier nicht.
      </p>
    </ConfirmDialog>
  );
}

interface FileRowProps {
  file: Unterlage;
  href: string;
  busy: boolean;
  error: Notice;
  onEdit: () => void;
  onDelete: () => void;
}

/** Eine Unterlage: Bezeichnung als Link auf die Datei, darunter Datum, Dateiname und Größe */
function FileRow({ file, href, busy, error, onEdit, onDelete }: FileRowProps) {
  return (
    <div className="history-row stack" style={{ alignItems: "stretch", gap: 4, overflowWrap: "anywhere" }}>
      <NewTabLink href={href}>{file.label}</NewTabLink>
      <span className="small muted">
        {formatDate(file.date)} · {file.filename} ({formatSize(file.size)})
      </span>
      <NoticeBanner notice={error} />
      <div className="actions" style={{ marginTop: 4 }}>
        <a className="btn btn-sm" href={`${href}?download`} aria-label={`${file.label} herunterladen`}>
          Herunterladen
        </a>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={onEdit} aria-label={`${file.label} ändern`}>
          Ändern
        </button>
        <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={onDelete} aria-label={`${file.label} löschen`}>
          Löschen
        </button>
      </div>
    </div>
  );
}

interface FileDialogProps extends Pick<UnterlagenCardProps, "today" | "beispiele" | "upload" | "save"> {
  /** null = neu hochladen */
  file: Unterlage | null;
  onClose: () => void;
  /** Ergebnis für die Karte; der Dialog schließt danach */
  onDone: (notice: Notice) => void;
}

/** Hochladen mit Bezeichnung und Datum, oder beides ändern; die Datei selbst lässt sich nicht tauschen */
function FileDialog({ file, today, beispiele, upload, save, onClose, onDone }: FileDialogProps) {
  const router = useRouter();
  const { busy, notice, setNotice, run } = useAction();
  const [label, setLabel] = useState(file?.label ?? "");
  // Der letzte Vorschlag aus dem Dateinamen: Eine andere Datei ersetzt ihn und füllt ein geleertes Feld, eine getippte Bezeichnung bleibt
  const suggested = useRef("");
  const labelInput = useRef<HTMLInputElement>(null);
  useFokusNachSperre(busy);

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    // Die Meldung zur vorigen Datei stünde sonst neben der neuen
    setNotice(null);
    const suggestion = labelFromFilename(event.target.files?.[0]?.name ?? "");
    if (!label || label === suggested.current) {
      setLabel(suggestion);
      // „Bezeichnung fehlt.“ gilt mit dem Vorschlag nicht mehr
      if (suggestion) labelInput.current?.dispatchEvent(new Event(FELD_GUELTIG));
    }
    suggested.current = suggestion;
  }

  async function add(form: FormData): Promise<Notice> {
    await upload(form);
    return { tone: "ok", text: "Unterlage hinzugefügt." };
  }

  async function change(id: string, date: string): Promise<Notice> {
    const { found } = await save(id, { label, date });
    if (found) return { tone: "ok", text: "Unterlage gespeichert." };
    // Mit der Zeile ist auch „Ändern“ weg, der Fokus geht auf die Meldung
    return { tone: "danger", text: "Die Unterlage wurde inzwischen gelöscht. Deine Änderung ist nicht gespeichert.", fokus: true };
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const done = file ? await change(file.id, String(form.get("date") ?? "")) : await add(form);
      // sync: erst die neue Liste, sonst öffnet der nächste Dialog mit dem alten Stand
      await router.invalidate({ sync: true });
      onDone(done);
      onClose();
    });
  }

  return (
    <FormDialog open title={file ? "Unterlage ändern" : "Unterlage hinzufügen"} onClose={onClose} gesperrt={busy}>
      <form noValidate className="stack" onSubmit={nachPruefung(onSubmit)}>
        <NoticeBanner notice={notice} />
        <fieldset className="fieldset-plain stack" disabled={busy}>
          {!file && (
            <Field label="Datei" hint={"PDF oder Bild (JPEG, PNG, WebP, HEIC), höchstens 20\u00a0MB."}>
              {(control) => (
                <FilePicker {...control} name="file" required accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" onChange={onFile} />
              )}
            </Field>
          )}
          <Field label="Bezeichnung" hint={beispiele}>
            {(control) => (
              <input
                {...control}
                ref={labelInput}
                name="label"
                required
                maxLength={MAX_LABEL}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            )}
          </Field>
          <Field label="Datum" hint="Etwa der Tag der Unterschrift. Danach ist die Liste sortiert.">
            {(control) => <DatumFeld {...control} name="date" required defaultValue={file?.date ?? today} />}
          </Field>
        </fieldset>
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {file ? (busy ? "Speichere …" : "Speichern") : busy ? "Wird hochgeladen …" : "Hinzufügen"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
