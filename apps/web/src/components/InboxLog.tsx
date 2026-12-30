import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type Ref, useEffect, useRef, useState } from "react";
import { fokusWoanders } from "../lib/fokus-woanders.ts";
import { formatDateTime } from "../lib/format.ts";
import { inboxMailStatus } from "../lib/inbox-mail-status.ts";
import { useAction } from "../lib/use-action.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { getInboxLog } from "../server/functions/inbox.ts";
import type { InboxLogMail } from "../server/modules/belege/index.ts";
import { FilterLeiste, zaehlerText } from "./ListenFilter.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Status } from "./Status.tsx";

type Log = Awaited<ReturnType<typeof getInboxLog>>;

function LogChips() {
  return (
    <nav aria-label="Filter" className="chip-row">
      {([undefined, "uebersprungen"] as const).map((mails) => (
        <Link
          key={mails ?? "alle"}
          to="/einstellungen"
          search={{ bereich: "email", mails }}
          activeOptions={{ exact: true }}
          resetScroll={false}
          className="chip"
        >
          {mails ? "Mit Übersprungenem" : "Alle"}
        </Link>
      ))}
    </nav>
  );
}

function LogMail({ mail, ref }: { mail: InboxLogMail; ref?: Ref<HTMLLIElement> }) {
  const status = inboxMailStatus(mail);
  return (
    <li ref={ref} tabIndex={ref ? -1 : undefined} style={{ overflowWrap: "anywhere" }}>
      <span className="muted">{formatDateTime(mail.createdAt)}</span> · {mail.subject || "(ohne Betreff)"} <span className="muted">von {mail.sender}</span>{" "}
      <Status tone={status.tone} inline detail={status.detail}>
        {status.text}
      </Status>
      {status.reasons.map((reason, index) => (
        <div key={index} className="muted">
          {reason}
        </div>
      ))}
    </li>
  );
}

/** Die abgerufenen Mails mit dem, was daraus wurde, die neueste zuerst; der Filter steht in der Adresse (#4424) */
export function InboxLog({ log, skipped }: { log: Log; skipped: boolean }) {
  const load = useServerFn(getInboxLog);
  const { busy, notice, run } = useAction();
  const [{ mails, hasMore, total }, setShown] = useState(log);
  useFokusNachSperre(busy);
  /** Die erste nachgeladene Mail: Mit der letzten Seite verschwindet „Mehr anzeigen“, dann bekommt sie den Fokus */
  const [firstNew, setFirstNew] = useState<string>();
  const firstNewRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (firstNew && firstNewRow.current && !fokusWoanders(null)) firstNewRow.current.focus();
  }, [firstNew]);
  // Nach einem Abruf oder einem Wechsel des Filters liefert die Seite den Anfang neu; er ersetzt das Nachgeladene
  const current = useRef(log);
  useEffect(() => {
    current.current = log;
    setShown(log);
    setFirstNew(undefined);
  }, [log]);
  if (total === 0 && !skipped) return null;
  const onMore = () =>
    run(async () => {
      const page = await load({ data: { skipped, before: mails.at(-1)?.id } });
      // Inzwischen steht ein anderer Filter oder ein neuer Abruf da: Die Seite gehört nicht mehr dazu
      if (current.current !== log) return;
      setShown({ ...page, mails: [...mails, ...page.mails] });
      if (!page.hasMore) setFirstNew(page.mails[0]?.id);
    });
  return (
    <section className="card" aria-labelledby="inbox-mails">
      <h2 id="inbox-mails">Abgerufene Mails</h2>
      <FilterLeiste label="Abgerufene Mails filtern" zaehler={zaehlerText(mails.length, total, ["Mail", "Mails"])}>
        <LogChips />
      </FilterLeiste>
      {mails.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Keine Mail mit übersprungenen Anhängen.{" "}
          <Link to="/einstellungen" search={{ bereich: "email" }} resetScroll={false}>
            Filter zurücksetzen
          </Link>
        </p>
      ) : (
        <ul className="stack small" style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {mails.map((mail) => (
            <LogMail key={mail.id} mail={mail} ref={mail.id === firstNew ? firstNewRow : undefined} />
          ))}
        </ul>
      )}
      <NoticeBanner notice={notice} />
      {hasMore && (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void onMore()}>
          Mehr anzeigen
        </button>
      )}
    </section>
  );
}
