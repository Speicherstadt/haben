import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const renderPdf = vi.hoisted(() => vi.fn());
vi.mock("./render-client.ts", async (original) => ({ ...(await original<typeof import("./render-client.ts")>()), createRenderClient: () => ({ renderPdf }) }));

const { RenderLimitError, RenderProcessError } = await import("./render-client.ts");
const { characterInPdf, embedsInPdf, setzeVorlage } = await import("./satz.ts");
const { ZeichenFehler } = await import("./zeichen-fehler.ts");

const ABGESTUERZT = "Der Render-Prozess wurde unerwartet beendet.";
const ZU_GROSS = "Das Rendern hat das Speicherlimit von 4096 MB überschritten.";
const bild = { data: new Uint8Array([1, 2, 3]), format: "png" as const };
const kassenbuch = () => setzeVorlage("kassenbuch.typ", { kunde: "Nordwerk GmbH" }, "2026-10-02", "Kassenbuch");

describe("Meldung, wenn der Render-Prozess endet", () => {
  const warnung = vi.spyOn(console, "warn");
  beforeEach(() => void warnung.mockReset().mockImplementation(() => {}));
  afterEach(() => void renderPdf.mockReset());

  it("nennt nach einem Absturz ungewöhnliche Zeichen als mögliche Ursache", async () => {
    renderPdf.mockRejectedValue(new RenderProcessError(ABGESTUERZT));
    await expect(kassenbuch()).rejects.toThrow(/^Kassenbuch konnte nicht erzeugt werden: Der Render-Prozess wurde unerwartet beendet\. .*Zeichen/);
  });

  it("nennt an einer Grenze den Umfang und keine Zeichen", async () => {
    renderPdf.mockRejectedValue(new RenderLimitError(ZU_GROSS));
    const fehler = await kassenbuch().catch((error: unknown) => error);
    expect(fehler).toBeInstanceOf(RenderProcessError);
    expect(String(fehler)).toMatch(/Speicherlimit von 4096 MB überschritten\. .*zu umfangreich/);
    expect(String(fehler)).not.toMatch(/Zeichen/);
  });

  it("schreibt für den Betreiber eine Warnung ohne Text aus dem Beleg", async () => {
    renderPdf.mockRejectedValue(new RenderProcessError(ABGESTUERZT));
    await expect(kassenbuch()).rejects.toThrow();
    expect(warnung.mock.calls).toEqual([[`Kassenbuch nicht gesetzt: ${ABGESTUERZT}`]]);
  });

  it("lässt eine Meldung von Typst einen internen Fehler bleiben, ohne Warnung", async () => {
    renderPdf.mockRejectedValue(new Error("unknown variable"));
    const fehler = await kassenbuch().catch((error: unknown) => error);
    expect(fehler).not.toBeInstanceOf(RenderProcessError);
    expect(warnung).not.toHaveBeenCalled();
  });

  it("nennt das Zeichen ohne Glyphe und den Text aus den Daten der Vorlage, ohne Warnung (#4573)", async () => {
    renderPdf.mockRejectedValue(new Error('the text `"G"` could not be displayed with font `"IBM Plex Sans"`'));
    const fehler = await kassenbuch().catch((error: unknown) => error);
    expect(fehler).toBeInstanceOf(ZeichenFehler);
    expect(String(fehler)).toContain("Haben kann das Zeichen „G“ (U+0047) nicht drucken. Es steht in „Nordwerk GmbH“.");
    expect(warnung).not.toHaveBeenCalled();
  });

  it("hält ein Bild nur dann für ungeeignet, wenn Typst es ablehnt", async () => {
    renderPdf.mockRejectedValueOnce(new Error("failed to decode image"));
    await expect(embedsInPdf(bild)).resolves.toBe(false);
    renderPdf.mockRejectedValueOnce(new RenderLimitError(ZU_GROSS));
    await expect(embedsInPdf(bild)).rejects.toThrow(/^Das Bild ließ sich nicht prüfen: .*Speicherlimit/);
  });

  it("hält ein Zeichen nur dann für nicht druckbar, wenn Typst es ablehnt (#4418)", async () => {
    renderPdf.mockRejectedValueOnce(new Error("text could not be displayed with any font"));
    await expect(characterInPdf("東")).resolves.toBe(false);
    renderPdf.mockRejectedValueOnce(new RenderProcessError(ABGESTUERZT));
    const fehler = await characterInPdf("東").catch((error: unknown) => error);
    expect(fehler).toBeInstanceOf(RenderProcessError);
    expect(String(fehler)).toMatch(/Ob Haben alle Zeichen drucken kann, ließ sich nicht prüfen: .*unerwartet beendet\. Bitte noch einmal/);
  });
});
