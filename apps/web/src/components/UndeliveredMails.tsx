import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { formatDate } from "../lib/format.ts";
import { type Notice, useAction } from "../lib/use-action.ts";
import { dismissUndeliveredMail } from "../server/functions/invoice-mail.ts";
import type { UndeliveredMail } from "../server/modules/rechnungen/index.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";

/**
 * Hinweis über dem Verlauf, wenn ein Zustellbericht im Postfach Empfänger nennt, die eine Mail nicht erreicht hat (#4222). Im Verlauf
 * bleibt sie „Gesendet“. Der Hinweis geht mit einem erneuten Versand oder mit „Abhaken“.
 */
export function UndeliveredMails({
  kind,
  id,
  mails,
  titel,
  readOnly = false,
  onDismissed,
}: {
  kind: "rechnung" | "angebot";
  id: string;
  mails: UndeliveredMail[];
  titel: (mail: UndeliveredMail) => string;
  readOnly?: boolean;
  /** Nimmt die Meldung samt Fokus auf, mit dem Hinweis verschwindet sein Knopf */
  onDismissed: (notice: Notice) => void;
}) {
  const router = useRouter();
  const dismiss = useServerFn(dismissUndeliveredMail);
  const { busy, notice, run } = useAction();
  if (mails.length === 0) return null;
  const onDismiss = () =>
    run(async () => {
      await dismiss({ data: { kind, id, bounceIds: mails.flatMap((mail) => mail.bounceIds) } });
      // sync: erst der neue Stand, dann die Meldung; sonst rollt sie beim Neuladen wieder aus dem Bild
      await router.invalidate({ sync: true });
      onDismissed({ tone: "ok", text: "Hinweis abgehakt.", fokus: true });
    });
  return (
    <>
      <div className="banner banner-warn banner-aktion" role="status" style={{ overflowWrap: "anywhere" }}>
        <div>
          {mails.map((mail) => (
            <div key={mail.mailId}>
              {titel(mail)} nicht zugestellt an {mail.recipients.join(", ")} (gemeldet am {formatDate(mail.reportedAt)}).
            </div>
          ))}
        </div>
        {!readOnly && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void onDismiss()}>
            Abhaken
          </button>
        )}
      </div>
      <NoticeBanner notice={notice} />
    </>
  );
}
