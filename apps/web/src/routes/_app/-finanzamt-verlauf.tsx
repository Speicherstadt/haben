import { useState } from "react";
import { FormDialog } from "../../components/FormDialog.tsx";
import { Status } from "../../components/Status.tsx";
import { TrimmedList } from "../../components/TrimmedList.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { type Data, STATUS_LABEL } from "./-finanzamt-daten.ts";

type Nachricht = Data["messages"][number];

/**
 * Verlauf der Abrufe und Sendungen: eine Zeile je Nachricht mit Betreff, Status und Datum, der volle Text im Dialog (#355:
 * statt jede Zeile zum Aufklappen); lange Verläufe gekürzt wie jede Liste (TrimmedList)
 */
export function History({ data }: { data: Data }) {
  return (
    <section className="card" aria-labelledby="history-heading" style={{ marginTop: 24 }}>
      <h2 id="history-heading">Verlauf</h2>
      {data.messages.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Noch keine Nachricht geprüft oder gesendet.
        </p>
      ) : (
        <TrimmedList items={data.messages} noun="Nachrichten" title="Verlauf" renderItem={(m) => <Zeile key={m.id} nachricht={m} />} />
      )}
    </section>
  );
}

function Zeile({ nachricht: m }: { nachricht: Nachricht }) {
  const [offen, setOffen] = useState(false);
  return (
    // Betreff links, Status rechts an der Kante mit dem Zeitpunkt als Auskunft (DESIGN.md, Status, Anordnung)
    <div className="history-row verlauf-zeile">
      <div className="verlauf-betreff">
        <button type="button" className="link-button" aria-haspopup="dialog" onClick={() => setOffen(true)}>
          {m.betreff}
        </button>
        {m.transferTicket && <span className="small muted">Ticket {m.transferTicket}</span>}
      </div>
      <NachrichtStatus nachricht={m} edge />
      <FormDialog open={offen} title={m.betreff} onClose={() => setOffen(false)}>
        <form method="dialog" noValidate className="stack">
          {/* Oben hält der Abstand des Dialogs (.form-dialog > form > :first-child) die Zeile von der Linie fern */}
          <p className="small muted verlauf-dialog-kopf">
            <NachrichtStatus nachricht={m} inline />
            {m.transferTicket ? `, Ticket ${m.transferTicket}` : ""}
          </p>
          {!m.ok && (
            // Klartext zuerst, der Code dahinter (DESIGN.md, Klartext zuerst); „Fehler“ sagt schon der Status darüber
            <p className="small verlauf-dialog-fehler">
              {m.message} <span className="muted">Code {m.code}</span>
            </p>
          )}
          <pre className="small verlauf-dialog-text">{m.text}</pre>
          <div className="actions">
            <button type="submit" className="btn">
              Schließen
            </button>
          </div>
        </form>
      </FormDialog>
    </div>
  );
}

/**
 * Status einer Nachricht mit dem Zeitpunkt als Auskunft: in der Zeile rechts an der Kante (`edge`), im Dialog in der Zeile
 * (`inline`). Das Wort bleibt kurz, den Fehlercode nennt der Dialog (DESIGN.md, Status, Wortlaut).
 */
function NachrichtStatus({ nachricht: m, edge = false, inline = false }: { nachricht: Nachricht; edge?: boolean; inline?: boolean }) {
  const detail = formatDateTime(m.createdAt);
  return m.ok ? (
    <Status tone={m.kind === "send" ? "ok" : "info"} edge={edge} inline={inline} detail={detail}>
      {STATUS_LABEL[m.kind]}
    </Status>
  ) : (
    <Status tone="danger" emphasis="urgent" edge={edge} inline={inline} detail={detail}>
      Fehler
    </Status>
  );
}
