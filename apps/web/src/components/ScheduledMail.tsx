import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef } from "react";
import { type Notice, useAction } from "../lib/use-action.ts";
import { cancelPlannedMail } from "../server/functions/invoice-mail.ts";
import type { ScheduledMail } from "../server/modules/rechnungen/index.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Select } from "./Select.tsx";
import { OutcomeStatus } from "./Status.tsx";

/** Tag und volle Stunde in Berliner Zeit */
export interface SendTime {
  date: string;
  hour: number;
}

const HOURS = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: `${hour} Uhr` }));

/** Termin im Versandformular (#4062). Die Felder erscheinen auf einen Klick, deshalb nimmt das Datum den Fokus */
export function SendTimeFields({ time, onTime, error }: { time: SendTime; onTime: (time: SendTime) => void; error: string | undefined }) {
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => fields.current?.querySelector("input")?.focus(), []);
  return (
    <div className="form-row cols-2" ref={fields}>
      <Field label="Datum" error={error}>
        {(control) => <DatumFeld {...control} value={time.date} onChange={(date) => onTime({ ...time, date })} required />}
      </Field>
      <Field label="Uhrzeit (deutsche Zeit)">
        {(control) => <Select {...control} value={String(time.hour)} options={HOURS} onChange={(hour) => onTime({ ...time, hour: Number(hour) })} />}
      </Field>
    </div>
  );
}

/** Solange einer geplant, unterwegs oder gescheitert ist, ersetzt sein Eintrag den Knopf zum Senden */
export const isOpen = (scheduled: ScheduledMail | null): scheduled is ScheduledMail => scheduled !== null && scheduled.status !== "dropped";

const EDIT_ID = "scheduled-mail-edit";

/** Nach dem Schließen des Formulars kehrt der Fokus auf den Knopf zurück, der es geöffnet hat */
export const focusScheduledMail = () => requestAnimationFrame(() => document.getElementById(EDIT_ID)?.focus());

function headline({ status, label }: ScheduledMail): string {
  if (status === "failed") return `Geplant war ${label}`;
  return status === "sending" ? "Die geplante E-Mail wird gerade gesendet" : `Geplant für ${label}`;
}

/** Geplanter Versand am Beleg (#4062): der Termin mit Ändern und Abbrechen oder warum er entfiel oder scheiterte */
export function ScheduledMailEntry({
  kind,
  id,
  scheduled,
  readOnly = false,
  primary = false,
  onEdit,
  onCancelled,
}: {
  kind: "rechnung" | "angebot";
  id: string;
  scheduled: ScheduledMail;
  readOnly?: boolean;
  /** Erneut zu senden ist der nächste Schritt am Beleg */
  primary?: boolean;
  onEdit: () => void;
  onCancelled: (notice: Notice) => void;
}) {
  const router = useRouter();
  const cancel = useServerFn(cancelPlannedMail);
  const { busy, notice, run } = useAction();
  const { status, label, note, to } = scheduled;
  if (status === "dropped") {
    return (
      <p className="small muted" style={{ margin: 0, overflowWrap: "anywhere" }}>
        Der für {label} geplante Versand ist entfallen: {note}
      </p>
    );
  }
  const failed = status === "failed";
  const onCancel = () =>
    run(async () => {
      await cancel({ data: { kind, id } });
      onCancelled({ tone: "ok", text: failed ? "Meldung verworfen." : "Geplanter Versand abgebrochen.", fokus: true });
      await router.invalidate();
    });
  return (
    <>
      <div className="history-row">
        <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
          {headline(scheduled)}
          <span className="small muted" style={{ display: "block" }}>
            An {to}
            {failed && ` · ${note}`}
          </span>
        </div>
        {failed && <OutcomeStatus ok={false}>Nicht gesendet</OutcomeStatus>}
      </div>
      <NoticeBanner notice={notice} />
      {!readOnly && status !== "sending" && (
        <div className="actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void onCancel()}
            aria-label={failed ? "Meldung verwerfen" : "Geplanten Versand abbrechen"}
          >
            {failed ? "Verwerfen" : "Abbrechen"}
          </button>
          <button type="button" id={EDIT_ID} className={failed && primary ? "btn btn-primary" : "btn"} disabled={busy} onClick={onEdit}>
            {failed ? "Neu senden" : "Ändern"}
          </button>
        </div>
      )}
    </>
  );
}
