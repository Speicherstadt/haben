import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./zwischenablage.ts";

/** Ein Textfeld, wie es document.createElement für den älteren Weg liefert */
const textarea = () => ({ value: "", style: {}, setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn() });

describe("copyText", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("schreibt über navigator.clipboard, wo es das gibt", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("abc")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("abc");
  });

  it("nimmt sonst den älteren Weg und meldet false, wenn auch der nicht geht (http:// im Heimnetz)", async () => {
    const execCommand = vi.fn(() => false);
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("document", { createElement: textarea, body: { appendChild: vi.fn() }, execCommand });
    expect(await copyText("abc")).toBe(false);
    expect(execCommand).toHaveBeenCalledWith("copy");
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => Promise.reject(new Error("verweigert")) } });
    expect(await copyText("abc")).toBe(false);
  });
});
