import { formatDuration, parseClockTime } from "@haben/core";
import { useState } from "react";
import { timeErrors } from "../lib/zeiteintrag.ts";
import { Field } from "./Field.tsx";
import { Optionsfelder } from "./Optionsfelder.tsx";
import type { ServiceEntryRow } from "./ServiceEntryForm.tsx";

const ARTEN = [
  { value: "dauer", label: "Nur Dauer" },
  { value: "von-bis", label: "Von/Bis" },
] as const;

type Art = (typeof ARTEN)[number]["value"];

/** Uhrzeit oder Dauer als Vorgabe im Feld: 540 → "9:00" */
const vorgabe = (minute: number | null | undefined) => (minute == null ? "" : formatDuration(minute));

/** Die Dauer aus Von und Bis; null, solange sie keine ergeben */
function spanne(start: string, end: string): string | null {
  const von = parseClockTime(start);
  const bis = parseClockTime(end);
  return von !== null && bis !== null && bis > von ? formatDuration(bis - von) : null;
}

/**
 * Die Angaben zur Zeit eines Eintrags samt Meldungen. Beim Wechsel zu „Nur Dauer“ gilt, was Von und Bis ergeben, damit
 * dort nicht die alte Dauer steht; Getipptes bleibt beim Hin- und Herschalten.
 */
export function useServiceEntryTime(entry: ServiceEntryRow | null) {
  const [art, setArt] = useState<Art>(entry?.startMinute == null ? "dauer" : "von-bis");
  const [duration, setDuration] = useState(vorgabe(entry?.minutes));
  const [start, setStart] = useState(vorgabe(entry?.startMinute));
  const [end, setEnd] = useState(vorgabe(entry?.endMinute));
  const waehle = (neu: Art) => {
    const berechnet = neu === "dauer" ? spanne(start, end) : null;
    if (berechnet !== null) setDuration(berechnet);
    setArt(neu);
  };
  return { art, waehle, duration, setDuration, start, setStart, end, setEnd, errors: timeErrors({ art, start, end, duration }) };
}

/**
 * Zeit eines Eintrags (#2572): wahlweise die Dauer oder Von und Bis am Arbeitstag. Im Formular stehen nur die Felder der
 * gewählten Art, readServiceEntry erkennt sie daran.
 */
export function ServiceEntryTime({
  time,
  error,
}: {
  time: ReturnType<typeof useServiceEntryTime>;
  error: (field: "start" | "end" | "duration") => string | undefined;
}) {
  const berechnet = spanne(time.start, time.end);
  return (
    <>
      <div style={{ gridColumn: "1 / -1" }}>
        <Optionsfelder label="Zeit erfassen als" options={ARTEN} value={time.art} onChange={time.waehle} />
      </div>
      {time.art === "dauer" ? (
        <Field label="Dauer" hint="Stunden:Minuten (1:30), Stunden dezimal (1,5) oder Minuten (90 min)." error={error("duration")}>
          {(control) => (
            <input {...control} name="duration" value={time.duration} onChange={(e) => time.setDuration(e.target.value)} placeholder="1:30" required />
          )}
        </Field>
      ) : (
        <div className="form-row cols-2">
          <Field label="Von" error={error("start")}>
            {(control) => <input {...control} name="start" value={time.start} onChange={(e) => time.setStart(e.target.value)} placeholder="9:00" required />}
          </Field>
          <Field label="Bis" hint={berechnet === null ? undefined : `Dauer: ${berechnet} Std.`} error={error("end")}>
            {(control) => <input {...control} name="end" value={time.end} onChange={(e) => time.setEnd(e.target.value)} placeholder="10:30" required />}
          </Field>
        </div>
      )}
    </>
  );
}
