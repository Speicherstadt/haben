import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildUstvaXml, TEST_HERSTELLER_ID } from "./xml.ts";

/**
 * Reihenfolge der Ereignisse am Kindprozess, die ein echter Prozess nicht verlässlich herstellt: Endet der Worker, bevor er die
 * Anfrage liest, meldet `send` den geschlossenen Kanal mal vor, mal nach `close` (unter Bun 1.5 auf Linux meist vorher).
 */
type Ablauf = { sendFehler?: Error; exitCode: number | null };

let ablauf: Ablauf;

vi.mock("node:child_process", () => ({
  spawn: () => {
    const child = Object.assign(new EventEmitter(), {
      stderr: new PassThrough(),
      exited: false,
      kill(signal: NodeJS.Signals) {
        // Ein schon beendeter Prozess bekommt kein Signal mehr; close kam oder kommt mit seinem Exit-Code
        if (child.exited) return false;
        child.exited = true;
        setTimeout(() => child.emit("close", null, signal), 5);
        return true;
      },
      send(_message: unknown, callback: (error: Error | null) => void) {
        setTimeout(() => callback(ablauf.sendFehler ?? null), 0);
        if (ablauf.exitCode !== null) {
          child.exited = true;
          setTimeout(() => child.emit("close", ablauf.exitCode, null), 20);
        }
        return true;
      },
    });
    return child;
  },
}));

const { EricProcessClient } = await import("./process-client.ts");

const xml = () =>
  buildUstvaXml({
    period: { year: 2026, month: 2 },
    steuernummer13: "9198011310010",
    figures: { kz81: 100_000, kz86: 0, kz66: 0, kz83: 19_000 },
    datenlieferant: { name: "A", strasse: "B", plz: "1", ort: "C" },
    herstellerId: TEST_HERSTELLER_ID,
    produktVersion: "0.1.0",
    test: true,
  });

const client = () => new EricProcessClient({ ericHome: "/opt/eric", workerPath: "/x/worker.ts", timeoutMs: 2000 });

describe("EricProcessClient, Anfrage über den IPC-Kanal scheitert", () => {
  beforeEach(() => {
    ablauf = { exitCode: null };
  });

  it("meldet den Exit-Code des Workers, auch wenn der geschlossene Kanal vor dem Ende des Prozesses gemeldet wird", async () => {
    ablauf = { sendFehler: new Error("Channel closed"), exitCode: 127 };
    const result = await client().validate(xml());
    expect(result.ok).toBe(false);
    expect(result.message).toBe("ERiC-Prozess abgestürzt (Exit-Code 127)");
  });

  it("meldet den Fehler beim Senden, wenn der Worker noch lief und deshalb beendet wurde", async () => {
    ablauf = { sendFehler: new Error("Channel closed"), exitCode: null };
    const result = await client().validate(xml());
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Anfrage an ERiC-Prozess fehlgeschlagen: Channel closed");
  });
});
