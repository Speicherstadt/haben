import { withLogComponent } from "./log-kontext.ts";
import { type Job, recordJobRun } from "./metriken.ts";

/**
 * Ein Hintergrundjob: `label` steht im Log, `run` gibt false zurück, wenn er Fehler gemeldet hat, ohne zu werfen
 * (etwa eine abgelaufene Bankverbindung). Beides zählt in /api/metrics als gescheiterter Lauf.
 */
export interface ScheduledJob {
  task: Job;
  label: string;
  run: () => Promise<boolean>;
}

async function succeeded({ label, run }: ScheduledJob): Promise<boolean> {
  try {
    return await run();
  } catch (error) {
    console.error(label, error);
    return false;
  }
}

/** Ein Job nach dem anderen; ein Fehler landet im Log und hält die übrigen nicht auf, der nächste Lauf versucht es erneut */
export async function runJob(job: ScheduledJob): Promise<void> {
  const { task, label } = job;
  // Jede Logzeile des Jobs trägt seinen Namen als Bereich (log-kontext.ts), wie in /api/metrics, auch die von lib-fints
  await withLogComponent(task, async () => {
    const started = performance.now();
    console.debug(`${label}: gestartet`);
    const ok = await succeeded(job);
    recordJobRun(task, ok);
    // Auch ein Lauf ohne Ergebnis, damit bei debug sichtbar ist, dass der Job lief und wie lange
    console.debug(`${label}: ${ok ? "fertig" : "gescheitert"}`, { ok, durationMs: Math.round(performance.now() - started) });
  });
}

/** Meldet die Fehler eines Abrufs einzeln im Log; ok, wenn es keine gab */
export function warnAll(errors: string[]): boolean {
  for (const error of errors) console.warn(error);
  return errors.length === 0;
}
