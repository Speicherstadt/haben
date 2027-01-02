import { useId } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { formatDate } from "../lib/format.ts";
import { type Notice, useAction } from "../lib/use-action.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { dismissUndeliveredMail } from "../server/functions/invoice-mail.ts";
import type { UndeliveredDocument, UndeliveredMail } from "../server/modules/rechnungen/index.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Mahnung und Vereinbarung über Raten gehen aus ihrer eigenen Karte hinaus, der Knopf neben dem Hinweis sendet die Rechnung */
const RESEND_CARD: Partial<Record<UndeliveredMail["kind"], { href: string; name: string }>> = {
  mahnung: { href: "#dunning-heading", name: "Mahnungen" },
  ratenzahlung: { href: "#raten-heading", name: "Ratenzahlung" },
};

function UndeliveredText({ mail, titel, readOnly }: { mail: UndeliveredMail; titel: string; readOnly: boolean }) {
  const card = RESEND_CARD[mail.kind];
  return (
    <>
      {titel} nicht zugestellt an {mail.recipients.join(", ")} (Zustellbericht vom {formatDate(mail.reportedAt)}).
      {!readOnly && (
        <>
          {" "}
          Prüfe die Adresse und sende erneut
          {card && (
            <>
              {" "}
              unter <a href={card.href}>{card.name}</a>
            </>
          )}
          .
        </>
      )}
    </>
  );
}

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
  kind: UndeliveredDocument["kind"];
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
  const textId = useId();
  useFokusNachSperre(busy);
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
        {mails.length === 1 ? (
          <div id={textId}>
            <UndeliveredText mail={mails[0]!} titel={titel(mails[0]!)} readOnly={readOnly} />
          </div>
        ) : (
          <ul id={textId} className="banner-list">
            {mails.map((mail) => (
              <li key={mail.mailId}>
                <UndeliveredText mail={mail} titel={titel(mail)} readOnly={readOnly} />
              </li>
            ))}
          </ul>
        )}
        {!readOnly && (
          <button type="button" className="btn btn-sm" aria-describedby={textId} disabled={busy} onClick={() => void onDismiss()}>
            {mails.length === 1 ? "Abhaken" : "Alle abhaken"}
          </button>
        )}
      </div>
      <NoticeBanner notice={notice} />
    </>
  );
}
