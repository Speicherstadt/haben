import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRenderClient, RenderLimitError, type RenderClient, type RenderClientOptions } from "./render-client.ts";

/* Speichergrenze des Render-Prozesses. Der Messwert kommt aus dem Test, so braucht keiner echten Speicher. */

const speicher = vi.hoisted(() => vi.fn<(pid: number | undefined) => Promise<number | "beendet" | null>>());
vi.mock("./prozess-speicher.ts", () => ({ belegterSpeicher: speicher }));

const MB = 1024 * 1024;
const ordner = mkdtempSync(join(tmpdir(), "haben-render-speicher-"));
const workerPath = join(ordner, "antwortet.ts");
writeFileSync(
  workerPath,
  `process.on("message", ({ id }) => setTimeout(() => process.send({ id, ok: true, sheet: { svg: String(process.pid), pages: 1 } }), 300));`,
);
const auftrag = (name: string) => ({ workspace: ordner, main: join(ordner, name), data: {}, files: [] });

describe("Speichergrenze des Render-Prozesses", () => {
  let client: RenderClient;
  const starten = (options: RenderClientOptions = {}) => (client = createRenderClient({ workerPath, ...options }));

  // void: Einen zurückgegebenen Mock riefe Vitest nach dem Test zum Aufräumen auf
  beforeEach(() => void speicher.mockReset().mockResolvedValue(50 * MB));
  afterEach(() => client.close());
  afterAll(() => rmSync(ordner, { recursive: true, force: true }));

  it("gilt ohne Angabe ab 1 GB", async () => {
    speicher.mockResolvedValue(1024 * MB);
    await expect(starten().render(auftrag("a.typ"))).rejects.toThrow(/Speicherlimit von 1024 MB/);
  });

  it("nennt den Arbeitsspeicher, wenn das Betriebssystem den Prozess beendet", async () => {
    speicher.mockImplementation(async (pid) => {
      process.kill(pid!, "SIGKILL");
      return 50 * MB;
    });
    const fehler = await starten()
      .render(auftrag("a.typ"))
      .catch((error: unknown) => error);
    expect(fehler).toBeInstanceOf(RenderLimitError);
    expect(String(fehler)).toMatch(/Arbeitsspeicher/);
  });

  it("stellt den wiederholten Auftrag nicht hinter wartende", async () => {
    starten({ maxMemoryBytes: 100 * MB });
    const { svg: ersterProzess } = await client.render(auftrag("eins.typ"));
    speicher.mockImplementation(async (pid) => (String(pid) === ersterProzess ? 200 : 50) * MB);
    const fertig: string[] = [];
    await Promise.all(["zwei.typ", "drei.typ"].map((name) => client.render(auftrag(name)).then(() => fertig.push(name))));
    expect(fertig).toEqual(["zwei.typ", "drei.typ"]);
  });

  it("rechnet eine verspätete Messung nicht dem nächsten Auftrag an", async () => {
    let melden!: (bytes: number) => void;
    speicher.mockImplementationOnce(() => new Promise((resolve) => (melden = resolve)));
    starten({ maxMemoryBytes: 100 * MB });
    const { svg: ersterProzess } = await client.render(auftrag("eins.typ"));
    const zweiter = client.render(auftrag("zwei.typ"));
    melden(200 * MB);
    await expect(zweiter).resolves.toMatchObject({ svg: ersterProzess });
  });

  it("misst nach dem Ende eines Auftrags nicht weiter", async () => {
    await starten().render(auftrag("eins.typ"));
    const messungen = speicher.mock.calls.length;
    expect(messungen).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(speicher).toHaveBeenCalledTimes(messungen);
  });
});
