import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import { belegterSpeicher } from "./prozess-speicher.ts";
import type { RenderedSheet, RenderJob, RenderRequest, RenderResponse } from "./render-protocol.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

export const RENDER_TIMEOUT_MS = 5_000;
/** Gemessen: 201 Seiten mit Tabellen rund 250 MB, 48 MB eigene Schriften rund 280 MB */
export const RENDER_MAX_MEMORY_BYTES = 1024 * 1024 * 1024;
const MEMORY_CHECK_MS = 25;
export const RENDER_IDLE_MS = 5 * 60_000;
const WORKER_PATH = join(PACKAGE_DIR, "src", "render-worker.ts");
/** Port 9 („discard“) auf dem eigenen Rechner: Typst scheitert beim Paketabruf sofort, statt zu warten */
const DEAD_PROXY = "http://127.0.0.1:9";
/**
 * Home ohne Paket-Cache: Unter /dev/null kann niemand etwas anlegen, auch root nicht. Einen Ordner im Temp-Verzeichnis
 * könnte jeder Nutzer des Rechners anlegen, und Typst fände darin dessen Pakete (README von typst/packages: cache-dir,
 * data-dir) und Schriften.
 */
const NO_HOME = "/dev/null/haben-render-ohne-home";

/**
 * Umgebung des Render-Prozesses: Nichts aus der App (Datenbank, Schlüssel) wird vererbt, das Netz ist über einen toten
 * Proxy gesperrt, und HOME zeigt ins Leere, damit Typst keinen Paket-Cache des Rechners findet.
 */
export function renderWorkerEnv(cacheDir?: string): Record<string, string> {
  const home = cacheDir ?? NO_HOME;
  return {
    PATH: process.env.PATH ?? "",
    HABEN_EINVOICE_DIR: PACKAGE_DIR,
    // Typst sucht Pakete unter dem Cache des Nutzers: unter Linux XDG_CACHE_HOME, unter macOS HOME/Library/Caches
    HOME: home,
    XDG_CACHE_HOME: home,
    XDG_DATA_HOME: home,
    // Bun legte übersetzten Code sonst unter XDG_CACHE_HOME ab, also im Paket-Cache des Layouts, und lüde ihn beim
    // nächsten Start von dort (Bun-Doku, „Environment variables“: „0“ schaltet den Zwischenspeicher ab)
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
    ...Object.fromEntries(["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"].map((name) => [name, DEAD_PROXY])),
  };
}

/** Wo Typst Pakete aus @preview ablegt, wenn HOME und XDG_CACHE_HOME auf cacheDir zeigen */
export const packageCacheRoot = (cacheDir: string): string =>
  process.platform === "darwin" ? join(cacheDir, "Library", "Caches", "typst", "packages") : join(cacheDir, "typst", "packages");

/** Der Prozess endete, bevor er antworten konnte; eine Meldung von Typst ist es nicht */
export class RenderProcessError extends Error {}

/** Er endete, weil der Auftrag zu lange brauchte oder zu viel Speicher */
export class RenderLimitError extends RenderProcessError {}

type Result = { sheet: RenderedSheet } | { pdf: string };

interface Pending {
  job: RenderJob;
  resolve: (result: Result) => void;
  reject: (error: Error) => void;
}

interface Running extends Pending {
  id: number;
  timer: NodeJS.Timeout;
  memory: NodeJS.Timeout;
  /** Der Prozess hat schon andere Aufträge gesetzt */
  reused: boolean;
}

export interface RenderClientOptions {
  timeoutMs?: number;
  idleMs?: number;
  /** Belegter Speicher (RSS), ab dem der Prozess beendet wird */
  maxMemoryBytes?: number;
  /** Austauschbar für Tests */
  workerPath?: string;
  /** Eigener Paket-Cache, etwa eines Layouts mit freigegebenen Paketen; ohne gibt es keine Pakete */
  cacheDir?: string;
}

export interface RenderClient {
  render: (job: RenderJob) => Promise<RenderedSheet>;
  /** Dasselbe als PDF/A-3b, etwa beim Festschreiben mit einem eigenen Layout */
  renderPdf: (job: RenderJob, date: string) => Promise<Uint8Array>;
  close: () => void;
}

/**
 * Startet den Worker über sh ohne Core-Dump: Der eines abgestürzten Bun-Prozesses ist mehrere GB groß (wie beim
 * ERiC-Worker). Start in „/“, wo nur root schreibt: Bun lädt von selbst `bunfig.toml` (deren `preload` ist Code) und
 * `.env` (Bun-Doku, „bunfig.toml“ und „Environment variables“), beides aus dem Startverzeichnis (das zeigt der Test
 * mit den untergeschobenen Dateien), und ins Temp-Verzeichnis kann jeder Nutzer des Rechners Dateien legen.
 */
function spawnWorker(workerPath: string, cacheDir?: string): ChildProcess {
  return spawn("/bin/sh", ["-c", 'ulimit -c 0 && exec "$@"', "sh", process.execPath, workerPath], {
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    serialization: "json",
    env: renderWorkerEnv(cacheDir),
    cwd: "/",
  });
}

/**
 * Hält einen Render-Prozess warm und gibt ihm die Aufträge nacheinander. Überschreitet einer das Zeitlimit oder die
 * Speichergrenze, wird der Prozess hart beendet und für den nächsten neu gestartet; ohne Aufträge endet er nach idleMs
 * von selbst.
 */
export function createRenderClient({
  timeoutMs = RENDER_TIMEOUT_MS,
  idleMs = RENDER_IDLE_MS,
  maxMemoryBytes = RENDER_MAX_MEMORY_BYTES,
  workerPath = WORKER_PATH,
  cacheDir,
}: RenderClientOptions = {}): RenderClient {
  const queue: Pending[] = [];
  let child: ChildProcess | undefined;
  let running: Running | undefined;
  let idleTimer: NodeJS.Timeout | undefined;
  let nextId = 1;
  /** Eigene Schriften, die der laufende Prozess schon hat; ein neuer Prozess bekommt sie wieder ganz */
  let sentFonts = new Set<string>();

  const stop = () => {
    child?.kill("SIGKILL");
    child = undefined;
  };

  const finish = (settle: (done: Running) => void) => {
    if (!running) return;
    const done = running;
    running = undefined;
    clearTimeout(done.timer);
    clearInterval(done.memory);
    settle(done);
    next();
  };

  /** Ein benutzter Prozess hält noch Speicher früherer Aufträge (Cache von Typst): Erst in einem neuen zählt nur dieser */
  const zuVielSpeicher = (meldung: string) => finish((p) => (p.reused ? queue.unshift(p) : p.reject(new RenderLimitError(meldung))));

  const onMessage = (response: RenderResponse) => {
    if (response.id !== running?.id) return;
    finish((pending) => (response.ok ? pending.resolve(response) : pending.reject(new Error(response.message))));
  };

  const start = (): ChildProcess => {
    const started = spawnWorker(workerPath, cacheDir);
    started.on("message", (message) => onMessage(message as RenderResponse));
    const gone = (signal: NodeJS.Signals | null) => {
      if (child !== started) return;
      child = undefined;
      // Eigene Abbrüche (stop) haben den Prozess schon ausgetragen; SIGKILL kommt hier vom Kernel, wenn der Arbeitsspeicher ausgeht
      if (signal === "SIGKILL") zuVielSpeicher("Der Render-Prozess wurde beendet, vermutlich reichte der Arbeitsspeicher nicht.");
      else finish((pending) => pending.reject(new RenderProcessError("Der Render-Prozess wurde unerwartet beendet.")));
    };
    started.on("exit", (_code, signal) => gone(signal));
    started.on("error", () => gone(null));
    sentFonts = new Set();
    // Ein wartender Prozess hält Befehle wie „haben export“ nicht am Leben; ein laufender Auftrag tut es über sein Zeitlimit
    started.unref();
    return started;
  };

  function next() {
    if (running) return;
    const pending = queue.shift();
    if (!pending) {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(stop, idleMs);
      idleTimer.unref();
      return;
    }
    clearTimeout(idleTimer);
    const reused = child !== undefined;
    child ??= start();
    const id = nextId++;
    const timer = setTimeout(() => {
      stop();
      finish((p) => p.reject(new RenderLimitError(`Das Rendern hat das Zeitlimit von ${timeoutMs / 1000} Sekunden überschritten.`)));
    }, timeoutMs);
    const { pid } = child;
    const memory = setInterval(() => {
      void belegterSpeicher(pid).then((bytes) => {
        // Ohne Messwert bleibt das Zeitlimit
        if (running?.id !== id || typeof bytes !== "number" || bytes < maxMemoryBytes) return;
        stop();
        zuVielSpeicher(`Das Rendern hat das Speicherlimit von ${Math.round(maxMemoryBytes / 1024 / 1024)} MB überschritten.`);
      });
    }, MEMORY_CHECK_MS);
    running = { ...pending, id, timer, memory, reused };
    const fonts = (pending.job.fonts ?? []).map(({ sha256, base64 }) => (sentFonts.has(sha256) ? { sha256 } : { sha256, base64 }));
    const request: RenderRequest = { ...pending.job, id, fonts };
    try {
      child.send(request);
      for (const { sha256 } of fonts) sentFonts.add(sha256);
    } catch (error) {
      finish((p) => p.reject(error instanceof Error ? error : new Error(String(error))));
    }
  }

  const enqueue = (job: RenderJob) =>
    new Promise<Result>((resolve, reject) => {
      queue.push({ job, resolve, reject });
      next();
    });

  return {
    render: (job) => enqueue(job).then((result) => ("sheet" in result ? result.sheet : Promise.reject(new Error("Kein SVG")))),
    renderPdf: (job, date) =>
      enqueue({ ...job, pdf: { date } }).then((result) =>
        "pdf" in result ? new Uint8Array(Buffer.from(result.pdf, "base64")) : Promise.reject(new Error("Kein PDF")),
      ),
    close: () => {
      clearTimeout(idleTimer);
      stop();
    },
  };
}
