import { fileURLToPath } from "node:url";

const preload = (datei: string) => `--preload=${fileURLToPath(new URL(datei, import.meta.url))}`;

/**
 * Umgebung, mit der `befehl` (E2E_SERVER_COMMAND) vor der App lädt, was nur der E2E-Server braucht: die längere
 * Keep-Alive-Frist (e2e/keep-alive.ts) und mit E2E_BMF_STUB=1 die nachgebaute Kursliste des BMF. Der vorab übersetzte
 * Server (scripts/container/aot.ts) startet mit `--preload` nicht; in ihm steckt dafür e2e/aot-vorab.ts.
 */
export function mitVorab(befehl: string, umgebung: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const vorab = [preload("./keep-alive-preload.ts"), ...(umgebung.E2E_BMF_STUB === "1" ? [preload("./bmf-stub.ts")] : [])];
  // Der TLS-Proxy der SSO-Tests gibt seine Umgebung an den Server weiter, die Preloads stehen dann schon darin
  const uebrige = (umgebung.BUN_OPTIONS ?? "").split(/\s+/).filter((option) => option && !vorab.includes(option));
  if (befehl.includes("--aot-program-file")) return { ...umgebung, BUN_OPTIONS: uebrige.join(" "), E2E_AOT_VORAB: "1" };
  return { ...umgebung, BUN_OPTIONS: [...vorab, ...uebrige].join(" ") };
}
