import { definePlugin } from "nitro";
import { announceSetupCode } from "../setup-code.ts";
import { holdAppRunningLock, modeStartupProblem } from "../sso-mode.ts";
import { ssoOnly } from "../sso-policy.ts";

// Betriebsart prüfen, dann den Einrichtungscode ins Log, solange Haben im Standardmodus kein Konto hat
export default definePlugin(async (nitroApp) => {
  // Solange die Anwendung läuft, verweigert die SSO-Übernahme auf der Kommandozeile die Arbeit. Nitro wartet nicht auf
  // Plugins, SIGTERM kann also kommen, während der erste Erwerb noch läuft: deshalb den close-Hook vor dem ersten await
  // anmelden; er gibt die Sperre frei, sobald sie steht (#3429).
  const lock = holdAppRunningLock();
  const release = lock.then(
    (done) => done,
    () => undefined,
  );
  nitroApp.hooks.hook("close", async () => (await release)?.());
  try {
    const problem = await modeStartupProblem();
    if (problem) {
      console.error(problem);
      process.exit(1);
    }
    await lock;
    if (!ssoOnly()) void announceSetupCode().catch((e: unknown) => console.error("Einrichtungscode", e));
  } catch (error) {
    console.error(`Die Startprüfung ist fehlgeschlagen (${error instanceof Error ? error.name : "unbekannt"}). Datenbank und Serverkonfiguration prüfen.`);
    process.exit(1);
  }
});
