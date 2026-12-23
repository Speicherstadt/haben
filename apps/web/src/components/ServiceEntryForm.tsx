import { billableAmount, formatDecimal, formatDuration } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../lib/format.ts";
import type { Notice } from "../lib/use-action.ts";
import { readServiceEntry, serviceEntrySource } from "../lib/zeiteintrag.ts";
import { saveServiceEntry, type getServiceEntries } from "../server/functions/leistungen.ts";
import { Field } from "./Field.tsx";
import { DatumFeld } from "./DatumFeld.tsx";
import { ServiceEntryTime, useServiceEntryTime } from "./ServiceEntryTime.tsx";
import { useSubmitCheck } from "../lib/use-submit-check.ts";

type Data = Awaited<ReturnType<typeof getServiceEntries>>;
export type ServiceEntryRow = Data["entries"][number];

/** Ohne Auswahl ist noch offen, ob ein Kundensatz hinterlegt ist. */
function rateHint(customer: Data["customers"][number] | undefined) {
  if (!customer) return undefined;
  return customer.hourlyRateCents === null
    ? "Der Kunde hat keinen Stundensatz. Ohne Angabe bleibt der Eintrag ohne Satz."
    : `Ohne Angabe gilt der Stundensatz des Kunden: ${formatDecimal(customer.hourlyRateCents)} €.`;
}

/** Speichern samt Meldung; busy sperrt den Knopf, solange der Server rechnet */
function useSpeichern(entry: ServiceEntryRow | null, onDone: (notice: Notice) => void) {
  const router = useRouter();
  const save = useServerFn(saveServiceEntry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function speichern(data: Parameters<typeof save>[0]["data"]["entry"]) {
    setBusy(true);
    setError(null);
    try {
      await save({ data: { id: entry?.id, entry: data } });
      await router.invalidate();
      onDone({ tone: "ok", text: entry ? "Eintrag gespeichert." : "Eintrag angelegt." });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, speichern };
}

/** Die Felder des Eintrags; Kunde ist gesteuert, weil der Hinweis zum Stundensatz von ihm abhängt */
function ServiceEntryFields({
  entry,
  today,
  offered,
  contactId,
  onContactChange,
  time,
  timeError,
}: {
  entry: ServiceEntryRow | null;
  today: string;
  offered: Data["customers"];
  contactId: string;
  onContactChange: (contactId: string) => void;
  time: ReturnType<typeof useServiceEntryTime>;
  timeError: (field: "start" | "end" | "duration") => string | undefined;
}) {
  return (
    <div className="form-row cols-2">
      <Field label="Kunde">
        {(control) => (
          <select {...control} name="contactId" value={contactId} onChange={(e) => onContactChange(e.target.value)} required autoFocus>
            <option value="" disabled>
              Kunde wählen
            </option>
            {offered.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Arbeitstag">{(control) => <DatumFeld {...control} name="workedOn" defaultValue={entry?.workedOn ?? today} required />}</Field>
      <ServiceEntryTime time={time} error={timeError} />
      <Field label="Stundensatz (€, optional)" hint={entry ? "Leer: bleibt, wie er ist." : rateHint(offered.find((c) => c.id === contactId))} announceHint>
        {(control) => (
          <input
            {...control}
            name="rate"
            inputMode="decimal"
            defaultValue={entry?.hourlyRateCents == null ? "" : formatDecimal(entry.hourlyRateCents)}
            placeholder="95,00"
          />
        )}
      </Field>
      <Field label="Abrechenbare Dauer (optional)" hint="Leer: wie erfasst. Eine andere Dauer, wenn du nur einen Teil berechnest.">
        {(control) => (
          <input {...control} name="billable" defaultValue={entry?.billableMinutes == null ? "" : formatDuration(entry.billableMinutes)} placeholder="1:00" />
        )}
      </Field>
      <Field label="Projekt (optional)" hint="Freier Text, zum Gruppieren und Filtern.">
        {(control) => <input {...control} name="project" defaultValue={entry?.project ?? ""} maxLength={200} />}
      </Field>
      <Field label="Tätigkeit (optional)" hint="Steht später auf der Rechnung." style={{ gridColumn: "1 / -1" }}>
        {(control) => <input {...control} name="description" defaultValue={entry?.description ?? ""} maxLength={2000} />}
      </Field>
    </div>
  );
}

/** Eintrag anlegen oder ändern (#417): Kunde, Arbeitstag, Dauer oder Von und Bis, Tätigkeit und, wenn er vom Satz des Kunden abweicht, ein eigener Stundensatz */
export function ServiceEntryForm({
  entry,
  customers,
  today,
  defaultContactId,
  onDone,
}: {
  entry: ServiceEntryRow | null;
  customers: Data["customers"];
  today: string;
  defaultContactId?: string;
  onDone: (notice: Notice) => void;
}) {
  // Archivierte und reine Lieferanten nur am eigenen Eintrag; eine Vorgabe aus ?kunde= nur, wenn sie angeboten wird
  const offered = customers.filter((c) => !c.inactive || c.id === entry?.contactId);
  const [contactId, setContactId] = useState(entry?.contactId ?? offered.find((c) => c.id === defaultContactId)?.id ?? "");

  const time = useServiceEntryTime(entry);
  // feldregeln: Pflichtfelder wie in den übrigen Formularen, dazu die Meldungen an den Zeitfeldern
  const check = useSubmitCheck(time.errors, { feldregeln: true });

  const { busy, error, setError, speichern } = useSpeichern(entry, onDone);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Die Meldung des letzten Versuchs gilt nicht mehr, auch wenn jetzt ein Feld das Absenden aufhält
    setError(null);
    if (!check.check()) return;
    const read = readServiceEntry(new FormData(event.currentTarget));
    if ("error" in read) return setError(read.error);
    await speichern({ contactId, ...read.entry });
  }

  return (
    <form ref={check.form} noValidate className="card stack" aria-label={entry ? "Eintrag ändern" : "Neuer Eintrag"} onSubmit={onSubmit}>
      <h2 style={{ margin: 0 }}>{entry ? "Eintrag ändern" : "Neuer Eintrag"}</h2>
      {entry?.source && (
        <p className="muted small" style={{ margin: 0 }}>
          Übernommen aus {serviceEntrySource(entry.source)}.
        </p>
      )}
      <ServiceEntryFields
        entry={entry}
        today={today}
        offered={offered}
        contactId={contactId}
        onContactChange={setContactId}
        time={time}
        timeError={check.error}
      />
      <label className="checkbox">
        <input type="checkbox" name="nonBillable" defaultChecked={entry?.nonBillable ?? false} />
        Nicht abrechenbar (erfasst, kommt aber nie in einen Rechnungsentwurf)
      </label>
      {entry && entry.hourlyRateCents !== null && (
        <p className="muted small" style={{ margin: 0 }}>
          Bisher abrechenbar: {formatDecimal(billableAmount(entry))} €.
        </p>
      )}
      {error && (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={() => onDone(null)}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {entry ? "Speichern" : "Anlegen"}
        </button>
      </div>
    </form>
  );
}
