import { type RunnerTask, TestRunner } from "vitest";
import { testDatabaseUrl } from "./test-umgebung.ts";

/*
 * Vitest bricht einen Test im Zeitlimit nicht ab: Er meldet ihn rot und startet den nächsten, während der alte in derselben
 * Datenbank weiterarbeitet. Dort scheiterten dann unbeteiligte Tests an fremden Zeilen, doppelten Schlüsseln und Deadlocks,
 * mit --no-isolate auch in der nächsten Datei (#4669). Der Lauf wartet deshalb, bis der alte Test fertig ist.
 *
 * Eine Klasse, weil Vitest hier nur Unterklassen von TestRunner annimmt. Ein Hook in test-setup.ts käme zu spät: Er liefe
 * erst nach den afterEach der Testdatei, und die räumen oft die Datenbank auf.
 */
export default class HabenTestRunner extends TestRunner {
  async onTaskFinished(test: RunnerTask): Promise<void> {
    await warteAufNachlauf(test);
  }

  /** Für ein beforeAll im Zeitlimit: Dann läuft kein Test, und onTaskFinished kommt nicht */
  override async onAfterRunSuite(suite: Parameters<TestRunner["onAfterRunSuite"]>[0]): Promise<void> {
    await super.onAfterRunSuite(suite);
    await warteAufNachlauf(suite);
  }
}

async function warteAufNachlauf({ name, result }: RunnerTask): Promise<void> {
  if (!testDatabaseUrl || !result?.errors) return;
  // Erst hier laden: Die meisten Testdateien brauchen den Postgres-Treiber nicht
  const { timedOut, waitUntilIdle } = await import("./test-nachlauf.ts");
  if (!timedOut(result.errors)) return;
  if (!(await waitUntilIdle(testDatabaseUrl)))
    console.warn(`„${name}“ arbeitet nach dem Zeitlimit weiter in der Datenbank. Fehler der nächsten Tests können davon kommen.`);
}
