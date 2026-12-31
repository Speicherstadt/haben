import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { Notice } from "../lib/use-action.ts";
import type { getOrderConfirmationDetail } from "../server/functions/order-confirmations.ts";
import { MailVerlauf } from "./MailVerlauf.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { focusOpenMail, OPEN_MAIL_ID } from "./ScheduledMail.tsx";
import { SendMailForm } from "./SendMail.tsx";
import { UndeliveredMails } from "./UndeliveredMails.tsx";

type Props = { id: string } & Pick<Awaited<ReturnType<typeof getOrderConfirmationDetail>>, "mails" | "undelivered">;

/** Festgeschriebene Auftragsbestätigung per E-Mail senden, mit dem bisherigen Versand (#4386) */
export function ConfirmationMailCard({ id, mails, undelivered }: Props) {
  const router = useRouter();
  const [mailing, setMailing] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  return (
    <section className="card" aria-labelledby="mail-heading">
      <h2 id="mail-heading">Per E-Mail</h2>
      <UndeliveredMails kind="auftragsbestaetigung" id={id} mails={undelivered} titel={() => "Auftragsbestätigung"} onDismissed={setNotice} />
      <MailVerlauf mails={mails} titel={() => "Auftragsbestätigung"} />
      <NoticeBanner notice={notice} />
      {mailing ? (
        // key: Nach einem Fehlversuch kommt darüber eine Zeile dazu; das Formular mit dem Getippten bleibt dabei stehen
        <SendMailForm
          key="mail"
          kind="auftragsbestaetigung"
          id={id}
          onDone={async (message) => {
            // sync: erst der neue Stand, dann die Meldung; sonst rollt sie beim Neuladen wieder aus dem Bild
            await router.invalidate({ sync: true });
            setMailing(false);
            setNotice({ tone: "ok", text: message, fokus: true });
          }}
          onCancel={() => {
            setMailing(false);
            focusOpenMail(OPEN_MAIL_ID);
          }}
        />
      ) : (
        <div className="actions">
          <button
            type="button"
            id={OPEN_MAIL_ID}
            className="btn"
            onClick={() => {
              setNotice(null);
              setMailing(true);
            }}
          >
            {mails.some((m) => m.ok) ? "Erneut senden" : "Auftragsbestätigung senden"}
          </button>
        </div>
      )}
    </section>
  );
}
