import { useRouter } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { AttachmentNames } from "../../../components/AttachmentNames.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { focusOpenMail, isOpen, OPEN_MAIL_ID, ScheduledMailEntry } from "../../../components/ScheduledMail.tsx";
import { SendMailForm } from "../../../components/SendMail.tsx";
import { OutcomeStatus } from "../../../components/Status.tsx";
import { UndeliveredMails } from "../../../components/UndeliveredMails.tsx";
import { formatDateTime } from "../../../lib/format.ts";
import type { Notice } from "../../../lib/use-action.ts";
import type { Detail } from "./-finales-angebot.tsx";

const OPEN_REMINDER_ID = "mail-nachfassen";

/** Bisheriger Versand des Angebots, auch gescheiterter */
function MailLog({ mails }: Pick<Detail, "mails">) {
  if (mails.length === 0)
    return (
      <p className="small muted" style={{ margin: 0 }}>
        Noch nicht per E-Mail versendet.
      </p>
    );
  return mails.map((m) => (
    <div key={m.id} className="history-row">
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        An {m.recipient}
        <span className="small muted" style={{ display: "block" }}>
          {formatDateTime(m.createdAt)}
          {!m.ok && ` · ${m.error}`}
        </span>
        <AttachmentNames names={m.attachments} />
      </div>
      <OutcomeStatus ok={m.ok}>{m.ok ? (m.kind === "nachfassen" ? "Nachgefasst" : "Gesendet") : "Fehlgeschlagen"}</OutcomeStatus>
    </div>
  ));
}

/** Versandhistorie und Formulare: das Angebot (erneut) senden oder nachfassen (#4052) */
export function MailCard({ data }: { data: Pick<Detail, "quote" | "mails" | "scheduledMail" | "undelivered" | "canRemind"> }) {
  const { quote, mails, scheduledMail, undelivered, canRemind } = data;
  const router = useRouter();
  const [mailing, setMailing] = useState<"angebot" | "nachfassen" | null>(null);
  const [mailNotice, setMailNotice] = useState<Notice>(null);
  const open = (kind: "angebot" | "nachfassen") => {
    setMailNotice(null);
    setMailing(kind);
  };
  return (
    <section className="card" aria-labelledby="mail-heading">
      <h2 id="mail-heading">Per E-Mail</h2>
      <UndeliveredMails
        kind="angebot"
        id={quote.id}
        mails={undelivered}
        titel={(m) => (m.kind === "nachfassen" ? "E-Mail zum Nachfassen" : "Angebot")}
        onDismissed={setMailNotice}
      />
      <MailLog mails={mails} />
      <NoticeBanner notice={mailNotice} />
      {/* Beim Nachfassen bleibt er stehen: Es ist eine weitere E-Mail und ändert ihn nicht */}
      {scheduledMail && mailing !== "angebot" && (
        <ScheduledMailEntry
          kind="angebot"
          id={quote.id}
          scheduled={scheduledMail}
          readOnly={mailing !== null}
          onEdit={quote.replacedBy ? undefined : () => open("angebot")}
          onCancelled={setMailNotice}
        />
      )}
      {quote.replacedBy ? (
        // Nur die jüngste Fassung geht hinaus (#1570); der Server sperrt den Versand ebenso
        <p className="small muted" style={{ margin: 0 }}>
          {`Ersetzt durch ${quote.replacedBy}; gesendet wird die jüngste Revision.`}
        </p>
      ) : mailing ? (
        // Redact zählt die Zeilen des Protokolls darüber mit: ohne key entstünde das Formular nach einem Fehlversuch neu, das Getippte wäre weg
        <Fragment key="mail">
          {mailing === "nachfassen" && <h3>Nachfassen</h3>}
          <SendMailForm
            kind={mailing}
            id={quote.id}
            scheduled={mailing === "angebot" ? scheduledMail : null}
            onDone={async (message) => {
              // sync: erst der neue Stand, dann die Meldung; sonst rollt sie beim Neuladen wieder aus dem Bild
              await router.invalidate({ sync: true });
              setMailing(null);
              setMailNotice({ tone: "ok", text: message, fokus: true });
            }}
            onCancel={() => {
              setMailing(null);
              focusOpenMail(mailing === "nachfassen" ? OPEN_REMINDER_ID : OPEN_MAIL_ID);
            }}
          />
        </Fragment>
      ) : isOpen(scheduledMail) && !canRemind ? null : (
        <div className="actions">
          {!isOpen(scheduledMail) && (
            <button type="button" id={OPEN_MAIL_ID} className="btn" onClick={() => open("angebot")}>
              {mails.some((m) => m.ok) ? "Erneut senden" : "Angebot senden"}
            </button>
          )}
          {canRemind && (
            <button type="button" id={OPEN_REMINDER_ID} className="btn" onClick={() => open("nachfassen")}>
              Nachfassen
            </button>
          )}
        </div>
      )}
    </section>
  );
}
