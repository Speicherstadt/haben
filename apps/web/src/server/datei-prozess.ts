import { spawn, type ChildProcess } from "node:child_process";
import { belegterSpeicher } from "@haben/dokumente/prozess-speicher";

const MESSUNG_MS = 25;
/**
 * So oft in Folge darf der Speicherwert fehlen, rund eine Sekunde. Gezählt statt gestoppt: Steht der App-Prozess selbst
 * eine Weile, ist die Frist danach nicht schon um.
 */
const MAX_MESSUNGEN_OHNE_WERT = 40;

/** Ein Auftrag je Kindprozess ohne App-Schlüssel, mit eigener Zeit- und Speichergrenze. */
export function dateiProzess<T>(worker: string, auftrag: object, timeoutMs: number, maxMemoryBytes: number): Promise<T | { fehler: string }> {
  type Antwort = T | { fehler: string };
  return new Promise((resolve) => {
    const zustand = { settled: false, ohneWert: 0 };
    const child: ChildProcess = spawn("/bin/sh", ["-c", 'ulimit -c 0 && exec "$@"', "sh", process.execPath, "--no-env-file", worker], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      serialization: "json",
      env: { PATH: process.env.PATH ?? "" },
      cwd: "/",
    });
    const finish = (result: Antwort, kill = false) => {
      if (zustand.settled) return;
      zustand.settled = true;
      clearTimeout(timeout);
      clearInterval(memory);
      if (kill) child.kill("SIGKILL");
      resolve(result);
    };
    const timeout = setTimeout(() => finish({ fehler: "Die PDF-Verarbeitung überschritt ihr Zeitlimit." }, true), timeoutMs);
    const memory = setInterval(() => {
      void belegterSpeicher(child.pid).then((bytesUsed) => {
        if (zustand.settled || bytesUsed === "beendet") return;
        zustand.ohneWert = bytesUsed === null ? zustand.ohneWert + 1 : 0;
        // Ein einzelner fehlender Wert heißt meist, dass der Prozess gerade endet; lebt er ohne Wert weiter, wird er beendet
        if (zustand.ohneWert >= MAX_MESSUNGEN_OHNE_WERT) {
          finish({ fehler: "Der Speicherverbrauch der PDF-Verarbeitung ließ sich nicht begrenzen." }, true);
        } else if (bytesUsed !== null && bytesUsed >= maxMemoryBytes) {
          finish({ fehler: "Die PDF-Verarbeitung überschritt ihr Speicherlimit." }, true);
        }
      });
    }, MESSUNG_MS);
    child.on("message", (message: Antwort) => finish(message));
    child.on("error", () => finish({ fehler: "Der PDF-Verarbeitungsprozess konnte nicht gestartet werden." }));
    child.on("close", () => finish({ fehler: "Der PDF-Verarbeitungsprozess wurde unerwartet beendet." }));
    child.send(auftrag, (error) => {
      if (error) finish({ fehler: "Die PDF-Verarbeitung konnte nicht gestartet werden." }, true);
    });
  });
}
