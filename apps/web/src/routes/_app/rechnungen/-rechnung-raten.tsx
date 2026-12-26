import { formatEuro, naechsteRate, type OffeneRate, summeOffen } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { NewTabLink } from "../../../components/NewTabLink.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { SendMailForm } from "../../../components/SendMail.tsx";
import { TrimmedList } from "../../../components/TrimmedList.tsx";
import { formatDate } from "../../../lib/format.ts";
import { useHeute } from "../../../lib/heute.ts";
import { useAction } from "../../../lib/use-action.ts";
import { ratenzahlungAufhebenFn, restFaelligStellenFn } from "../../../server/functions/ratenzahlung.ts";
import type { Detail } from "./-rechnung-daten.ts";

type Rueckfrage = "rest" | "aufheben" | null;

/** Ratenzahlung zur Rechnung (#4065): Stand jeder Rate, das Schreiben, „Rest fällig stellen“ und „Aufheben“ */
export function Ratenzahlung({
  data,
  inhaber,
  mailingId,
  onMail,
  onMailDone,
}: {
  data: Detail;
  inhaber: boolean;
  mailingId: string | undefined;
  onMail: (id: string) => void;
  onMailDone: (message: string) => void;
}) {
  const router = useRouter();
  const today = useHeute();
  const rest = useServerFn(restFaelligStellenFn);
  const lift = useServerFn(ratenzahlungAufhebenFn);
  const { busy, notice, setNotice, run } = useAction();
  const [frage, setFrage] = useState<Rueckfrage>(null);
  if (data.ratenzahlungen.length === 0) return null;
  const { invoice, statusFacts } = data;
  const stand = statusFacts?.raten?.stand ?? [];
  const spaeter = summeOffen(stand.filter((r) => r.dueDate > today));
  const aenderbar = inhaber && naechsteRate(stand) !== null;

  // Die Knöpfe verschwinden mit der Aktion: Die Meldung steht in der Karte und bekommt den Fokus
  async function ausfuehren(aktion: typeof rest, meldung: string) {
    const ok = await run(async () => {
      await aktion({ data: invoice.id });
      await router.invalidate();
    });
    if (ok) setNotice({ tone: "ok", text: meldung, fokus: true });
  }

  return (
    <section className="card" aria-labelledby="raten-heading">
      <h2 id="raten-heading">Ratenzahlung</h2>
      <TrimmedList items={stand} noun="Raten" title="Raten" renderItem={(rate) => <RateZeile key={rate.nr} rate={rate} von={stand.length} today={today} />} />
      {data.ratenzahlungen.map(({ id, agreedOn, liftedOn }) => (
        <div key={id} className="history-row">
          <NewTabLink href={`/api/ratenzahlung/${id}`}>Vereinbarung vom {formatDate(agreedOn)}</NewTabLink>
          <span className="small muted">
            {liftedOn ? (
              `aufgehoben am ${formatDate(liftedOn)}`
            ) : aenderbar ? (
              <button type="button" className="link-button" onClick={() => onMail(id)}>
                per E-Mail
              </button>
            ) : null}
          </span>
        </div>
      ))}
      {mailingId && <SendMailForm key={mailingId} kind="ratenzahlung" id={mailingId} onDone={onMailDone} />}
      <NoticeBanner notice={notice} />
      {aenderbar && (
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={() => setFrage("aufheben")}>
            Aufheben
          </button>
          {spaeter > 0 && (
            <button type="button" className="btn" disabled={busy} onClick={() => setFrage("rest")}>
              Rest fällig stellen
            </button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={frage === "rest"}
        title="Rest fällig stellen?"
        confirmLabel="Rest fällig stellen"
        facts={[{ label: "Heute fällig werden", value: formatEuro(spaeter), strong: true }]}
        onConfirm={() => void ausfuehren(rest, "Der Rest ist heute fällig, ab morgen lässt er sich mahnen.")}
        onClose={() => setFrage(null)}
      >
        <p>
          Alle späteren Raten werden heute fällig. Ob du das verlangen darfst, hängt davon ab, was ihr vereinbart habt; das Schreiben von Haben regelt es nicht.
        </p>
        <p>Der Kunde bekommt davon keine Nachricht.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={frage === "aufheben"}
        title="Ratenzahlung aufheben?"
        confirmLabel="Ratenzahlung aufheben"
        danger
        facts={statusFacts?.raten ? [{ label: "Dann wieder fällig am", value: formatDate(statusFacts.raten.faelligLautRechnung) }] : []}
        onConfirm={() => void ausfuehren(lift, "Die Ratenzahlung ist aufgehoben.")}
        onClose={() => setFrage(null)}
      >
        <p>
          Danach gilt wieder die Fälligkeit der Rechnung für den ganzen offenen Betrag. Das Schreiben bleibt gespeichert, der Kunde bekommt keine Nachricht.
        </p>
      </ConfirmDialog>
    </section>
  );
}

function RateZeile({ rate: { nr, dueDate, amount, open }, von, today }: { rate: OffeneRate; von: number; today: string }) {
  const teils = open > 0 && open !== amount;
  return (
    <div className="history-row">
      <div>
        Rate {nr} von {von}
        <span className="small muted" style={{ display: "block" }}>
          {/* Auch ausgebucht oder verrechnet füllt eine Rate, darum nicht „bezahlt“ */}
          {open === 0 ? "erledigt" : dueDate < today ? `überfällig seit ${formatDate(dueDate)}` : `fällig ${formatDate(dueDate)}`}
          {teils && `, noch ${formatEuro(open)}`}
        </span>
      </div>
      <span className="amount">{formatEuro(amount)}</span>
    </div>
  );
}
