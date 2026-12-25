import { type Belegart, belegartWorte, sendTimeProblem } from "@haben/core";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "../lib/format.ts";
import { uploadInvoiceAttachments } from "../server/functions/invoice-attachments.ts";
import { getMailDraft, getScheduleDraft, planDocumentMail, sendDocumentMail } from "../server/functions/invoice-mail.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { AttachmentNames } from "./AttachmentNames.tsx";
import { Field } from "./Field.tsx";
import { type SendTime, SendTimeFields } from "./ScheduledMail.tsx";
import { ZusatzAnhaenge, uploadPendingAttachments } from "./SendMailAttachments.tsx";
import { TemplateChoice } from "./SendMailTemplate.tsx";

type Draft = Awaited<ReturnType<typeof getMailDraft>>;

/** Zusätzliche Anhänge zur Auswahl gibt es bei Rechnung (#272) und Angebot (#415) */
function extraAttachmentsOf(draft: Draft): { id: string; filename: string }[] {
  return "extraAttachments" in draft ? (draft.extraAttachments as { id: string; filename: string }[]) : [];
}

/** Hält Entwurf, Felder und lokal ausgewählte Anhänge des Versandformulars zusammen */
function useMailFormState(kind: "rechnung" | "mahnung" | "angebot", id: string) {
  const router = useRouter();
  const load = useServerFn(getMailDraft);
  const loadSchedule = useServerFn(getScheduleDraft);
  const upload = useServerFn(uploadInvoiceAttachments);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [schedule, setSchedule] = useState<Awaited<ReturnType<typeof getScheduleDraft>> | null>(null);
  /** Gewählter Termin (#4062); null heißt jetzt senden */
  const [sendTime, setSendTime] = useState<SendTime | null>(null);
  const [timeClicked, setTimeClicked] = useState(false);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [copyToMe, setCopyToMe] = useState(true);
  const [ansprechpartnerCopy, setAnsprechpartnerCopy] = useState(false);
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadedKey = useRef<string | null>(null);

  useEffect(() => {
    const key = `${kind}:${id}`;
    if (loadedKey.current === key) return;
    let active = true;
    Promise.all([load({ data: { kind, id } }), kind === "mahnung" ? null : loadSchedule({ data: { kind, id } })])
      .then(([d, s]) => {
        if (!active) return;
        loadedKey.current = key;
        const planned = s?.planned;
        const extra = extraAttachmentsOf(d).map((a) => a.id);
        setDraft(d);
        setSchedule(s);
        setTo(planned?.to ?? d.to);
        setSubject(planned?.subject ?? d.subject);
        setBody(planned?.body ?? d.body);
        setAttachmentIds(planned ? extra.filter((a) => planned.attachmentIds.includes(a)) : extra);
        if (!planned) return;
        setCopyToMe(planned.copyToMe);
        setAnsprechpartnerCopy(planned.ansprechpartnerCopy);
        setSendTime(planned.time);
      })
      .catch((e: unknown) => active && setLoadError(errorMessage(e)));
    return () => {
      active = false;
    };
  }, [load, loadSchedule, kind, id]);

  async function prepareAttachmentIds(): Promise<{ ids: string[]; uploaded: boolean; error: string | null }> {
    if (kind !== "rechnung" || pendingFiles.length === 0) return { ids: attachmentIds, uploaded: false, error: null };
    const { uploadedIds, addedRows, failedFiles, errors } = await uploadPendingAttachments(upload, id, pendingFiles);
    const nextIds = addedRows.length > 0 ? [...new Set([...attachmentIds, ...uploadedIds])] : attachmentIds;
    if (addedRows.length > 0) {
      setDraft((prev) => {
        if (!prev || !("extraAttachments" in prev)) return prev;
        const existing = extraAttachmentsOf(prev);
        const seen = new Set(existing.map((a) => a.id));
        return { ...prev, extraAttachments: [...existing, ...addedRows.filter((a) => !seen.has(a.id))] } as Draft;
      });
      setAttachmentIds(nextIds);
    }
    setPendingFiles(failedFiles);
    return { ids: nextIds, uploaded: addedRows.length > 0, error: errors.length > 0 ? errors.join(" ") : null };
  }

  return {
    router,
    draft,
    schedule,
    sendTime,
    setSendTime,
    timeClicked,
    setTimeClicked,
    loadError,
    to,
    setTo,
    subject,
    setSubject,
    body,
    setBody,
    copyToMe,
    setCopyToMe,
    ansprechpartnerCopy,
    setAnsprechpartnerCopy,
    attachmentIds,
    setAttachmentIds,
    pendingFiles,
    setPendingFiles,
    prepareAttachmentIds,
  };
}

/** Schließt das Formular; bis der neue Stand geladen ist, bleiben die Knöpfe gesperrt */
type OnDone = (message: string) => void | Promise<void>;

/** Prüft und sendet das Formular, oder plant den Versand, wenn ein Termin gewählt ist */
function useMailSubmit(kind: "rechnung" | "mahnung" | "angebot", id: string, state: ReturnType<typeof useMailFormState>, onDone: OnDone) {
  const send = useServerFn(sendDocumentMail);
  const plan = useServerFn(planDocumentMail);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  useFokusNachSperre(busy);
  const { sendTime } = state;
  const {
    form,
    error: fehler,
    check,
  } = useSubmitCheck({
    to: state.to.trim() === "" ? "Trag die E-Mail-Adresse ein." : null,
    subject: state.subject.trim() === "" ? "Trag einen Betreff ein." : null,
    body: state.body.trim() === "" ? "Trag den Text der E-Mail ein." : null,
    date: sendTime && (sendTime.date === "" ? "Trag das Datum ein." : sendTimeProblem(sendTime.date, sendTime.hour, new Date())),
  });

  /** Was schiefging, oder null; dann hat `onDone` das Formular geschlossen */
  async function submit(): Promise<string | null> {
    const prepared = await state.prepareAttachmentIds();
    if (prepared.uploaded) void state.router.invalidate();
    if (prepared.error) return prepared.error;
    const mail = { to: state.to, subject: state.subject, body: state.body, copyToMe: state.copyToMe, ansprechpartnerCopy: state.ansprechpartnerCopy };
    const mitAnhaengen = { ...mail, attachmentIds: prepared.ids };
    const planned = state.schedule?.planned;
    const seen = planned ? { id: planned.id, unresolved: planned.unresolved } : null;
    if (kind !== "mahnung" && sendTime) {
      await plan({ data: { kind, id, mail: mitAnhaengen, seen, ...sendTime } });
      await onDone("Versand geplant.");
      return null;
    }
    const result = await send({ data: kind === "mahnung" ? { kind, id, mail } : { kind, id, mail: mitAnhaengen, seen } });
    if (!result.ok) return `${result.unresolved ? "Ungeklärt" : "Nicht gesendet"}: ${result.error}`;
    await onDone(`An ${state.to} gesendet.`);
    return null;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!check()) return;
    setBusy(true);
    setSubmitError(null);
    const problem = await submit().catch(errorMessage);
    // Auch was scheitert, steht im Protokoll und kann den geplanten Versand geändert haben
    if (problem) void state.router.invalidate();
    setSubmitError(problem);
    setBusy(false);
  }

  return { form, fehler, busy, error: submitError ?? state.loadError, onSubmit };
}

/**
 * Formular zum Versand einer Rechnung, Mahnung oder eines Angebots per E-Mail. Empfänger, Betreff und Text kommen aus der
 * Vorlage und lassen sich vor dem Senden ändern. Gibt es mehrere Vorlagen für Art und Sprache (#2501), wählt man darunter.
 */
export function SendMailForm({
  kind,
  art,
  id,
  onDone,
  onBack,
}: {
  kind: "rechnung" | "mahnung" | "angebot";
  /** Belegart der Rechnung (#3744) */
  art?: Belegart;
  id: string;
  onDone: OnDone;
  /** Schließt das Formular, ohne einen geplanten Versand zu ändern (#4062) */
  onBack?: () => void;
}) {
  const state = useMailFormState(kind, id);
  const { form, fehler, busy, error, onSubmit } = useMailSubmit(kind, id, state, onDone);

  if (!state.draft?.configured) return <FormUnavailable loading={!state.draft} error={error} onBack={onBack} />;

  return (
    <form
      ref={form}
      className="stack"
      style={{ gap: 10 }}
      onSubmit={onSubmit}
      noValidate
      aria-label={`${{ rechnung: belegartWorte(art).wort, mahnung: "Mahnung", angebot: "Angebot" }[kind]} per E-Mail senden`}
    >
      {state.draft.absender && (
        <p className="small muted" style={{ margin: 0, overflowWrap: "anywhere" }}>
          Absender: {state.draft.absender}
        </p>
      )}
      <EmpfaengerFeld to={state.to} onTo={state.setTo} quelle={state.draft.empfaengerQuelle} vorbelegt={Boolean(state.draft.to)} error={fehler("to")} />
      <TemplateChoice choices={state.draft.templates} subject={state.subject} body={state.body} setSubject={state.setSubject} setBody={state.setBody} />
      <Field label="Betreff" error={fehler("subject")}>
        {(control) => <input {...control} value={state.subject} onChange={(e) => state.setSubject(e.target.value)} required />}
      </Field>
      <Field label="Text" error={fehler("body")}>
        {(control) => <textarea {...control} value={state.body} onChange={(e) => state.setBody(e.target.value)} rows={8} required />}
      </Field>
      {state.draft.signature && (
        <div className="small muted" style={{ overflowWrap: "anywhere" }}>
          <p style={{ margin: 0 }}>Darunter hängt Haben die Pflichtangaben der Gesellschaft an (§ 35a GmbHG):</p>
          <p style={{ margin: "4px 0 0", whiteSpace: "pre-line" }}>{state.draft.signature}</p>
        </div>
      )}
      <AttachmentNames names={state.draft.attachments} />
      <ZusatzAnhaenge
        art={art}
        anhaenge={extraAttachmentsOf(state.draft)}
        gewaehlt={state.attachmentIds}
        onGewaehlt={state.setAttachmentIds}
        canAdd={kind === "rechnung"}
        pendingFiles={state.pendingFiles}
        onAddFiles={(files) =>
          state.setPendingFiles((prev) => {
            const seen = new Set(prev.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
            const fresh = files.filter((f) => !seen.has(`${f.name}:${f.size}:${f.lastModified}`));
            return [...prev, ...fresh];
          })
        }
        onRemovePending={(index) => state.setPendingFiles((prev) => prev.filter((_, i) => i !== index))}
        busy={busy}
        planned={state.sendTime !== null}
      />
      <KopieWahl
        ansprechpartnerEmail={kind !== "angebot" && "ansprechpartnerEmail" in state.draft ? state.draft.ansprechpartnerEmail : ""}
        ansprechpartnerCopy={state.ansprechpartnerCopy}
        onAnsprechpartnerCopy={state.setAnsprechpartnerCopy}
        copyPossible={state.draft.copyPossible}
        copyToMe={state.copyToMe}
        onCopyToMe={state.setCopyToMe}
      />
      {state.sendTime && <SendTimeFields time={state.sendTime} onTime={state.setSendTime} error={fehler("date")} focus={state.timeClicked} />}
      {error && (
        <div className="banner banner-danger" role="alert" style={{ overflowWrap: "anywhere" }}>
          {error}
        </div>
      )}
      <SendActions state={state} busy={busy} onBack={onBack} />
    </form>
  );
}

/** Solange der Entwurf fehlt: Er lädt noch, ließ sich nicht laden, oder es gibt keinen E-Mail-Zugang */
function FormUnavailable({ loading, error, onBack }: { loading: boolean; error: string | null; onBack: (() => void) | undefined }) {
  if (loading && !error)
    return (
      <p className="small muted" style={{ margin: 0 }}>
        Lädt …
      </p>
    );
  return (
    <>
      {error ? (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      ) : (
        <p className="small" style={{ margin: 0 }}>
          Für den Versand fehlt noch der E-Mail-Zugang:{" "}
          <Link to="/einstellungen" search={{ bereich: "email" }}>
            Einstellungen › E-Mail
          </Link>
          .
        </p>
      )}
      {onBack && (
        <div className="actions">
          <button type="button" className="btn" onClick={onBack}>
            Zurück
          </button>
        </div>
      )}
    </>
  );
}

/** Knöpfe unter dem Formular; einer davon sendet oder plant, je nachdem, ob ein Termin gewählt ist (#4062) */
function SendActions({ state, busy, onBack }: { state: ReturnType<typeof useMailFormState>; busy: boolean; onBack: (() => void) | undefined }) {
  const { schedule, sendTime, setSendTime, setTimeClicked } = state;
  const planned = schedule?.planned;
  const onToggle = () => {
    setTimeClicked(true);
    setSendTime(sendTime ? null : (planned?.time ?? schedule?.suggestion ?? null));
  };
  return (
    <div className="actions">
      {onBack && planned && (
        <button type="button" className="btn" disabled={busy} onClick={onBack}>
          Zurück
        </button>
      )}
      {schedule && (
        <button type="button" className="btn" disabled={busy} onClick={onToggle}>
          {sendTime ? "Jetzt senden …" : "Später senden …"}
        </button>
      )}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {sendTime ? (busy ? "Plant …" : "Versand planen") : busy ? "Sendet …" : "Jetzt senden"}
      </button>
    </div>
  );
}

/**
 * Die beiden Kopien unter dem Empfänger (#912, #272): an den Ansprechpartner am Beleg, wenn er eine Adresse hat, und
 * blind an sich selbst, wenn es dafür eine Adresse gibt. Beim Angebot ist der Ansprechpartner schon der Empfänger, dort entfällt die erste Kopie.
 */
export function KopieWahl({
  ansprechpartnerEmail,
  ansprechpartnerCopy,
  onAnsprechpartnerCopy,
  copyPossible,
  copyToMe,
  onCopyToMe,
}: {
  ansprechpartnerEmail: string;
  ansprechpartnerCopy: boolean;
  onAnsprechpartnerCopy: (an: boolean) => void;
  copyPossible: boolean;
  copyToMe: boolean;
  onCopyToMe: (an: boolean) => void;
}) {
  return (
    <>
      {ansprechpartnerEmail && (
        <label className="checkbox" style={{ overflowWrap: "anywhere" }}>
          <input type="checkbox" checked={ansprechpartnerCopy} onChange={(e) => onAnsprechpartnerCopy(e.target.checked)} />
          Kopie an {ansprechpartnerEmail}
        </label>
      )}
      {copyPossible && (
        <label className="checkbox">
          <input type="checkbox" checked={copyToMe} onChange={(e) => onCopyToMe(e.target.checked)} />
          Blindkopie an mich
        </label>
      )}
    </>
  );
}

/** Empfänger mit Quelle (#912) oder dem Hinweis, dass beim Kunden keine Adresse hinterlegt ist */
function EmpfaengerFeld({
  to,
  onTo,
  quelle,
  vorbelegt,
  error,
}: {
  to: string;
  onTo: (to: string) => void;
  quelle: string;
  /** Der Entwurf hatte schon eine Adresse; sonst steht der Hinweis zum Nachtragen */
  vorbelegt: boolean;
  error: string | null | undefined;
}) {
  // Das Formular ersetzt den Knopf, der es geöffnet hat; ohne neues Ziel ginge der Fokus verloren (docs/barrierefreiheit.md)
  const feld = useRef<HTMLInputElement>(null);
  useEffect(() => feld.current?.focus(), []);
  return (
    <>
      <Field label="An" error={error}>
        {(control) => <input {...control} ref={feld} value={to} onChange={(e) => onTo(e.target.value)} placeholder="kunde@example.com" required />}
      </Field>
      {quelle && (
        <p className="small muted" style={{ margin: "-4px 0 0" }}>
          Empfänger {quelle}.
        </p>
      )}
      {!vorbelegt && (
        <p className="small muted" style={{ margin: "-6px 0 0" }}>
          Beim Kunden ist keine E-Mail-Adresse hinterlegt; im Kontakt eintragen, dann ist sie beim nächsten Mal vorbelegt.
        </p>
      )}
    </>
  );
}
