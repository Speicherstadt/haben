import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useId, useState } from "react";
import { meldungMitFokus } from "../lib/fokus-woanders.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { dismissSkippedAttachments } from "../server/functions/inbox.ts";
import type { OpenSkippedMail } from "../server/modules/belege/index.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Status } from "./Status.tsx";
import { TrimmedList } from "./TrimmedList.tsx";

function SkippedMail({ mail, busy, onDismiss }: { mail: OpenSkippedMail; busy: boolean; onDismiss: () => void }) {
  const titleId = useId();
  const senderId = useId();
  return (
    <div className="history-row skipped-mail">
      <div className="verlauf-betreff">
        <span id={titleId}>{mail.subject || "(ohne Betreff)"}</span>
        <span id={senderId} className="small muted">
          von {mail.sender || "unbekannt"} · abgerufen {formatDateTime(mail.createdAt)}
          {mail.direction === "ausgang" && " · Ordner für Ausgangsrechnungen"}
        </span>
        {mail.skipped.map((reason, index) => (
          <span key={index} className="small">
            {reason}
          </span>
        ))}
      </div>
      <button type="button" className="btn btn-sm" aria-describedby={`${titleId} ${senderId}`} disabled={busy} onClick={onDismiss}>
        Abhaken
      </button>
    </div>
  );
}

/**
 * Anhänge aus dem Postfach, die Haben nicht übernommen hat, bis jemand sie abhakt (#4424). Sonst fehlte eine Rechnung, ohne dass es
 * jemand merkt: Die Mail gilt als abgeholt. `total` zählt auch Mails, die über der Grenze des Servers liegen.
 */
export function SkippedAttachments({ mails, total }: { mails: OpenSkippedMail[]; total: number }) {
  const router = useRouter();
  const dismiss = useServerFn(dismissSkippedAttachments);
  const { busy, notice, setNotice, run } = useAction();
  useFokusNachSperre(busy);
  const [asking, setAsking] = useState(false);
  const onDismiss = (ids: string[]) =>
    run(async () => {
      await dismiss({ data: { ids } });
      // sync: erst der neue Stand, dann die Meldung; sonst rollt sie beim Neuladen wieder aus dem Bild
      await router.invalidate({ sync: true });
      const text = ids.length === 1 ? "Mail abgehakt. Sie steht" : `${ids.length} Mails abgehakt. Sie stehen`;
      setNotice(meldungMitFokus(`${text} weiter unter Einstellungen › E-Mail › Abgerufene Mails.`, null));
    });
  return (
    <>
      {mails.length > 0 && (
        <section className="card" aria-labelledby="skipped-attachments">
          <div className="skipped-mails-head">
            <h2 id="skipped-attachments">Nicht übernommene Anhänge aus E-Mails</h2>
            <Status tone="warn" emphasis="notice" edge>
              {total} {total === 1 ? "Mail" : "Mails"}
            </Status>
          </div>
          <p className="small muted" style={{ maxWidth: 760 }}>
            Hier kann eine Rechnung fehlen. Sieh in der Mail nach, lade die Datei selbst hoch oder lass sie dir neu schicken. Danach hakst du die Mail ab. Unter{" "}
            <Link to="/einstellungen" search={{ bereich: "email", mails: "uebersprungen" }} hash="inbox-mails">
              Abgerufene Mails
            </Link>{" "}
            bleibt sie stehen.
          </p>
          <TrimmedList
            items={mails}
            renderItem={(mail) => <SkippedMail key={mail.id} mail={mail} busy={busy} onDismiss={() => void onDismiss([mail.id])} />}
            noun="Mails"
            title="Nicht übernommene Anhänge aus E-Mails"
            notice={notice}
          />
          {mails.length > 1 && (
            <div className="actions">
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setAsking(true)}>
                {total > mails.length ? `Die neuesten ${mails.length} abhaken` : "Alle abhaken"}
              </button>
            </div>
          )}
          <ConfirmDialog
            open={asking}
            title={`${mails.length} Mails abhaken?`}
            confirmLabel="Abhaken"
            onConfirm={() => void onDismiss(mails.map((mail) => mail.id))}
            onClose={() => setAsking(false)}
          >
            <p>Die Hinweise verschwinden hier und kommen nicht wieder. Unter Einstellungen › E-Mail › Abgerufene Mails bleiben sie mit Grund stehen.</p>
          </ConfirmDialog>
        </section>
      )}
      <NoticeBanner notice={notice} />
    </>
  );
}
