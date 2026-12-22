import { formatDuration, parseClockTime } from "@haben/core";
import { useState } from "react";
import { Field } from "./Field.tsx";
import { Optionsfelder } from "./Optionsfelder.tsx";
import type { ServiceEntryRow } from "./ServiceEntryForm.tsx";

const ARTEN = [
  { value: "dauer", label: "Nur Dauer" },
  { value: "von-bis", label: "Von/Bis" },
] as const;

/** Uhrzeit als Vorgabe im Feld: 540 → "9:00" */
const vorgabe = (minute: number | null | undefined) => (minute == null ? "" : formatDuration(minute));

/** Unter „Bis“: die Dauer, die sich aus den Uhrzeiten ergibt; nichts, solange sie keine ergeben */
function dauerHinweis(start: string, end: string): string | undefined {
  const von = parseClockTime(start);
  const bis = parseClockTime(end);
  return von !== null && bis !== null && bis > von ? `Dauer: ${formatDuration(bis - von)} Std.` : undefined;
}

/**
 * Zeit eines Eintrags (#2572): wahlweise die Dauer oder Von und Bis am Arbeitstag. Im Formular stehen nur die Felder der
 * gewählten Art, readServiceEntry erkennt sie daran.
 */
export function ServiceEntryTime({ entry }: { entry: ServiceEntryRow | null }) {
  const [art, setArt] = useState<(typeof ARTEN)[number]["value"]>(entry?.startMinute == null ? "dauer" : "von-bis");
  const [start, setStart] = useState(vorgabe(entry?.startMinute));
  const [end, setEnd] = useState(vorgabe(entry?.endMinute));
  return (
    <>
      <div style={{ gridColumn: "1 / -1" }}>
        <Optionsfelder label="Zeit erfassen als" options={ARTEN} value={art} onChange={setArt} />
      </div>
      {art === "dauer" ? (
        <Field label="Dauer" hint="Stunden:Minuten (1:30), Stunden dezimal (1,5) oder Minuten (90 min).">
          {(control) => <input {...control} name="duration" defaultValue={entry ? formatDuration(entry.minutes) : ""} placeholder="1:30" required />}
        </Field>
      ) : (
        <div className="form-row cols-2">
          <Field label="Von">
            {(control) => <input {...control} name="start" value={start} onChange={(e) => setStart(e.target.value)} placeholder="9:00" required />}
          </Field>
          <Field label="Bis" hint={dauerHinweis(start, end)} announceHint>
            {(control) => <input {...control} name="end" value={end} onChange={(e) => setEnd(e.target.value)} placeholder="10:30" required />}
          </Field>
        </div>
      )}
    </>
  );
}
