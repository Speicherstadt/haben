import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";

/**
 * Belegter Speicher des Prozesses in Bytes, `null` ohne Wert. Endet ein Prozess, gibt der Kern erst den Speicher frei
 * (`exit_mm`) und meldet ihn später als Zombie (`exit_notify`); dazwischen fehlt VmRSS schon, der Zustand ist aber noch
 * nicht Z: https://github.com/torvalds/linux/blob/v6.8/kernel/exit.c#L858-L891
 */
export async function belegterSpeicher(pid: number | undefined): Promise<number | "beendet" | null> {
  if (pid === undefined) return "beendet";
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    // Ein beendeter Worker (Zombie) hat keine VmRSS-Zeile mehr: nicht abbrechen, sondern IPC-Antwort/close abwarten
    if (/^State:\s+[XZ]/m.test(status)) return "beendet";
    const kib = /^VmRSS:\s+(\d+) kB$/m.exec(status)?.[1];
    return kib ? Number(kib) * 1024 : null;
  } catch {
    // Auch ENOENT kann bedeuten, dass /proc ganz fehlt (etwa auf macOS). ps und die Lebensprobe unterscheiden das vom Prozessende.
    return new Promise((resolve) => {
      execFile("ps", ["-o", "rss=", "-p", String(pid)], (psError, stdout) => {
        if (psError || !/^\s*\d+\s*$/.test(stdout)) {
          try {
            process.kill(pid, 0);
            resolve(null);
          } catch {
            resolve("beendet");
          }
          return;
        }
        resolve(Number(stdout) * 1024);
      });
    });
  }
}
