import { appendFileSync } from "node:fs";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { dauernJeProjekt, type TestZeit, zusammenfassung } from "./dauern.ts";

/**
 * Misst in der CI die Dauer jedes Projekts (e2e/dauern.ts) und macht den Lauf rot, wenn eines seine Grenze
 * überschreitet. Nur mit E2E_DAUER_PRUEFEN=1 und nur, wenn sonst alles grün ist: Ein Lauf mit Fehlern oder nur
 * einem Teil der Tests misst nichts Brauchbares. Playwright ruft den Reporter mit `new` auf; eine Funktion, die ein
 * Objekt zurückgibt, genügt dafür.
 */
export default function dauerReporter(): Reporter {
  const tests: TestZeit[] = [];
  return {
    onTestEnd(test: TestCase, result: TestResult) {
      const projekt = test.parent.project()?.name;
      if (projekt && result.status !== "skipped") tests.push({ projekt, beginn: result.startTime.getTime(), dauer: result.duration });
    },
    async onEnd(result: FullResult) {
      if (!process.env.E2E_DAUER_PRUEFEN || result.status !== "passed") return undefined;
      const dauern = dauernJeProjekt(tests);
      if (process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Dauer je Projekt\n\n${zusammenfassung(dauern)}\n`);
      }
      const zuLang = dauern.filter(({ sekunden, grenze }) => sekunden > grenze);
      for (const { projekt, sekunden, grenze } of zuLang) {
        console.log(
          `::error::E2E-Projekt ${projekt} brauchte ${sekunden} s, Grenze ${grenze} s: einen Abschnitt abspalten, der vom Abzug beginnt (docs/entwicklung.md, Ende-zu-Ende-Tests)`,
        );
      }
      return zuLang.length > 0 ? { status: "failed" as const } : undefined;
    },
    printsToStdio: () => false,
  };
}
