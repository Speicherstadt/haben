import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createRenderClient, type RenderClient } from "./render-client.ts";
import type { RenderJob } from "./render-protocol.ts";

/* Ein Auftrag darf die folgenden weder scheitern lassen noch aufhalten: Alle eingebauten Vorlagen teilen sich einen Prozess (satz.ts) */

const ordner = mkdtempSync(join(tmpdir(), "haben-render-ausfall-"));
const auftrag = (data: unknown): RenderJob => ({ workspace: ordner, main: join(ordner, "x.typ"), data, files: [] });

/** Antwortet mit der Zahl seiner Aufträge; bei „zu groß“ und ab dem zweiten „groß“ beendet ihn der Kernel */
const workerPath = join(ordner, "worker.ts");
writeFileSync(
  workerPath,
  `let auftraege = 0;
process.on("message", ({ id, data }) => {
  auftraege++;
  if (data === "zu groß" || (data === "groß" && auftraege > 1)) process.kill(process.pid, "SIGKILL");
  else process.send({ id, ok: true, sheet: { svg: "", pages: auftraege } });
});`,
);

describe("Ein Auftrag und die folgenden", () => {
  let client: RenderClient;
  afterEach(() => client.close());
  afterAll(() => rmSync(ordner, { recursive: true, force: true }));

  it("beendet der Kernel den schon benutzten Prozess aus Speichermangel, läuft der Auftrag in einem neuen", async () => {
    client = createRenderClient({ workerPath });
    await client.render(auftrag("groß"));
    await expect(client.render(auftrag("groß"))).resolves.toMatchObject({ pages: 1 });
  });

  it("wiederholt ihn nur einmal, danach läuft der nächste", async () => {
    client = createRenderClient({ workerPath });
    await client.render(auftrag("gewöhnlich"));
    const zuGross = client.render(auftrag("zu groß"));
    const naechster = client.render(auftrag("gewöhnlich"));
    await expect(zuGross).rejects.toThrow(/Arbeitsspeicher/);
    await expect(naechster).resolves.toMatchObject({ pages: 1 });
  });

  it("meldet einen Auftrag, der sich nicht senden lässt, und nimmt den nächsten sofort", async () => {
    client = createRenderClient({ workerPath, timeoutMs: 60_000 });
    const erster = client.render(auftrag("gewöhnlich"));
    const unsendbar = client.render(auftrag({ betrag: 1n }));
    const naechster = client.render(auftrag("gewöhnlich"));
    await expect(unsendbar).rejects.toThrow();
    await expect(erster).resolves.toMatchObject({ pages: 1 });
    await expect(naechster).resolves.toMatchObject({ pages: 2 });
  });
});
