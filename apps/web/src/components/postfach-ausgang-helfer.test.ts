import { afterEach, describe, expect, it, vi } from "vitest";

const eintrag = vi.hoisted(() => ({ mimeType: "application/xml", filename: "rechnung.xml", base64: btoa("<a/>") }));
const gespeichert = vi.hoisted(() => [] as { type: string; filename: string }[]);
vi.mock("../server/functions/inbox.ts", () => ({ readInboxOutgoing: async () => eintrag }));
vi.mock("../lib/download.ts", () => ({ saveBlob: (blob: Blob, filename: string) => gespeichert.push({ type: blob.type, filename }) }));

const { originalAnsehen } = await import("./postfach-ausgang-helfer.ts");

describe("Original einer wartenden Ausgangsrechnung ansehen (#4203)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("öffnet ein XML nie im Ursprung von Haben, sondern speichert es", async () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    await originalAnsehen("1");
    expect(open).not.toHaveBeenCalled();
    expect(gespeichert).toEqual([{ type: "application/octet-stream", filename: "rechnung.xml" }]);
  });
});
