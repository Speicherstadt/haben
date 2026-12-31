import { Link, useRouter } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { AttachmentNames } from "../../../components/AttachmentNames.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { focusOpenMail, isOpen, OPEN_MAIL_ID, ScheduledMailEntry } from "../../../components/ScheduledMail.tsx";
import { SendMailForm } from "../../../components/SendMail.tsx";
import { OutcomeStatus } from "../../../components/Status.tsx";
import { UndeliveredMails } from "../../../components/UndeliveredMails.tsx";
import { formatDateTime } from "../../../lib/format.ts";
import { useBereichAktiv } from "../../../lib/use-bereich.ts";
import { useVertrieb } from "../../../lib/use-rolle.tsx";
import type { Notice } from "../../../lib/use-action.ts";
import type { Detail } from "./-finales-angebot.tsx";

const KNOPF_ID = { angebot: OPEN_MAIL_ID, nachfassen: "mail-nachfassen", abrufbestaetigung: "mail-auftragsbestaetigung" };
type Art = keyof typeof KNOPF_ID;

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
        {m.kind === "auftragsbestaetigung" ? "Auftragsbestätigung an" : "An"} {m.recipient}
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

/** Die Auftragsbestätigung auf Abruf geht vom Angebot hinaus (#4386), eine festgeschriebene von ihrer eigenen Seite */
function useBestaetigungSendbar({ quote, orderConfirmations }: Pick<Detail, "quote" | "orderConfirmations">) {
  const aktiv = useBereichAktiv("/auftragsbestaetigungen");
  const vertrieb = useVertrieb();
  return aktiv && !vertrieb && quote.decision === "angenommen" && quote.einmaligGewaehlt && orderConfirmations.length === 0;
}

function Knoepfe({ arten, mails, open }: Pick<Detail, "mails"> & { arten: Art[]; open: (art: Art) => void }) {
  if (arten.length === 0) return null;
  const bestaetigt = mails.some((m) => m.ok && m.kind === "auftragsbestaetigung");
  const text = {
    angebot: mails.some((m) => m.ok && m.kind !== "auftragsbestaetigung") ? "Erneut senden" : "Angebot senden",
    nachfassen: "Nachfassen",
    abrufbestaetigung: bestaetigt ? "Auftragsbestätigung erneut senden" : "Auftragsbestätigung senden",
  };
  return (
    <div className="actions">
      {arten.map((art) => (
        <button key={art} type="button" id={KNOPF_ID[art]} className="btn" onClick={() => open(art)}>
          {text[art]}
        </button>
      ))}
    </div>
  );
}

function Formularkopf({ art, quoteId }: { art: Art; quoteId: string }) {
  if (art === "angebot") return null;
  if (art === "nachfassen") return <h3>Nachfassen</h3>;
  return (
    <>
      <h3>Auftragsbestätigung</h3>
      <p className="small muted" style={{ margin: 0 }}>
        Das PDF entsteht beim Senden und wird nicht aufgehoben. Mit eigener Nummer und gespeichertem PDF:{" "}
        <Link to="/auftragsbestaetigungen/neu" search={{ angebot: quoteId }}>
          Bestätigung festschreiben
        </Link>
      </p>
    </>
  );
}

const UNZUSTELLBAR: Partial<Record<Detail["undelivered"][number]["kind"], string>> = {
  nachfassen: "E-Mail zum Nachfassen",
  auftragsbestaetigung: "Auftragsbestätigung",
};

/** Versandhistorie und Formulare: das Angebot (erneut) senden, nachfassen (#4052) oder die Auftragsbestätigung senden (#4386) */
export function MailCard({ data }: { data: Pick<Detail, "quote" | "mails" | "scheduledMail" | "undelivered" | "canRemind" | "orderConfirmations"> }) {
  const { quote, mails, scheduledMail, undelivered, canRemind } = data;
  const router = useRouter();
  const [mailing, setMailing] = useState<Art | null>(null);
  const [mailNotice, setMailNotice] = useState<Notice>(null);
  const sendbar = { angebot: !isOpen(scheduledMail), nachfassen: canRemind, abrufbestaetigung: useBestaetigungSendbar(data) };
  const open = (kind: Art) => {
    setMailNotice(null);
    setMailing(kind);
  };
  return (
    <section className="card" aria-labelledby="mail-heading">
      <h2 id="mail-heading">Per E-Mail</h2>
      <UndeliveredMails kind="angebot" id={quote.id} mails={undelivered} titel={(m) => UNZUSTELLBAR[m.kind] ?? "Angebot"} onDismissed={setMailNotice} />
      <MailLog mails={mails} />
      <NoticeBanner notice={mailNotice} />
      {/* Beim Nachfassen und bei der Auftragsbestätigung bleibt er stehen: Es ist eine weitere E-Mail und ändert ihn nicht */}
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
          <Formularkopf art={mailing} quoteId={quote.id} />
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
              focusOpenMail(KNOPF_ID[mailing]);
            }}
          />
        </Fragment>
      ) : (
        <Knoepfe arten={(Object.keys(KNOPF_ID) as Art[]).filter((art) => sendbar[art])} mails={mails} open={open} />
      )}
    </section>
  );
}
