import { testClient } from "./test-db-client.ts";
import { databaseName, withDatabase } from "./test-db-url.ts";

/** So lange darf in der Datenbank nichts passieren, bis der Nachlauf als beendet gilt: Zwischen zwei Abfragen rechnet ein Test auch */
const QUIET_SECONDS = 2;
/** Danach geht der Lauf trotzdem weiter: Ein Test in einer Endlosschleife hielte ihn sonst für immer an */
const MAX_SECONDS = 30;
const POLL_SECONDS = 0.2;

/** Ob Vitest den Test oder einen seiner Hooks wegen des Zeitlimits aufgegeben hat (Meldung: `makeTimeoutError` in Vitest) */
export const timedOut = (errors: readonly { message: string }[] | undefined): boolean =>
  errors?.some(({ message }) => /^(?:Test|Hook) timed out in /.test(message)) ?? false;

/**
 * Wartet, bis in der Datenbank hinter `url` zwei Sekunden lang nichts mehr passiert; false, wenn sie nach einer halben
 * Minute noch arbeitet. Die Pausen macht Postgres, weil `vi.useFakeTimers` die Uhr des Prozesses anhalten kann.
 */
export async function waitUntilIdle(url: string, { quiet = QUIET_SECONDS, max = MAX_SECONDS } = {}): Promise<boolean> {
  const admin = testClient(withDatabase(url, "postgres"), { max: 1 });
  const name = databaseName(url);
  const started = performance.now();
  try {
    let quietPolls = 0;
    while (quietPolls * POLL_SECONDS < quiet) {
      if (performance.now() - started > max * 1000) return false;
      await admin`select pg_sleep(${POLL_SECONDS})`;
      // state_change zeigt auch eine Abfrage, die zwischen zwei Blicken begann und endete
      const busy = await admin`select 1 from pg_stat_activity where datname = ${name} and backend_type = 'client backend'
        and (state <> 'idle' or state_change > clock_timestamp() - make_interval(secs => ${POLL_SECONDS * 2})) limit 1`;
      quietPolls = busy.length > 0 ? 0 : quietPolls + 1;
    }
    return true;
  } finally {
    await admin.end();
  }
}
