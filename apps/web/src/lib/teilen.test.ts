import { afterEach, describe, expect, it, vi } from "vitest";
import { kannTeilen, ladeDateien, rechnungsdateien, teileDateien } from "./teilen.ts";

const pdf = new File(["%PDF"], "Rechnung-1.pdf", { type: "application/pdf" });
const abgelehnt = (name: string) => vi.fn(() => Promise.reject(new DOMException("", name)));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("rechnungsdateien", () => {
  it("nimmt bei ZUGFeRD das PDF, das XML steckt darin", () => {
    expect(rechnungsdateien({ id: "a", format: "zugferd" })).toEqual(["/api/rechnung/a/pdf"]);
  });

  it("nimmt bei einer XRechnung das XML dazu, denn es ist die Rechnung", () => {
    for (const format of ["xrechnung-cii", "xrechnung-ubl"] as const) {
      expect(rechnungsdateien({ id: "a", format })).toEqual(["/api/rechnung/a/pdf", "/api/rechnung/a/xml"]);
    }
  });
});

describe("kannTeilen", () => {
  it("fragt den Browser nach einem PDF, nicht nur nach dem Teilen von Text", () => {
    const canShare = vi.fn((data: ShareData) => data.files?.[0]?.type === "application/pdf");
    expect(kannTeilen({ canShare })).toBe(true);
    expect(kannTeilen({ canShare: () => false })).toBe(false);
  });

  it("ist ohne canShare und ohne Browser falsch", () => {
    expect(kannTeilen({})).toBe(false);
    expect(kannTeilen(undefined)).toBe(false);
  });
});

describe("ladeDateien", () => {
  const antwort = (name: string, type: string) =>
    new Response("Inhalt", { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` } });

  it("behält Dateinamen und Reihenfolge und nennt das XML beim Typ", async () => {
    const fetch = vi.fn(async (url: string) =>
      url.includes("/xml") ? antwort("Rechnung-1-cii-Müller.xml", "text/plain; charset=utf-8") : antwort("Rechnung-1-Müller.pdf", "application/pdf"),
    );
    vi.stubGlobal("fetch", fetch);
    const dateien = await ladeDateien(["/api/rechnung/a/pdf", "/api/rechnung/a/xml"], new AbortController().signal);
    expect(dateien.map((datei) => [datei.name, datei.type])).toEqual([
      ["Rechnung-1-Müller.pdf", "application/pdf"],
      ["Rechnung-1-cii-Müller.xml", "application/xml"],
    ]);
    // Dieselbe Datei wie beim Herunterladen
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/rechnung/a/pdf?download", "/api/rechnung/a/xml?download"]);
  });

  it("wirft den Text des Servers, wenn eine Datei fehlt", async () => {
    vi.stubGlobal("fetch", async () => new Response("Nicht gefunden", { status: 404 }));
    await expect(ladeDateien(["/api/angebot/a"], new AbortController().signal)).rejects.toThrow("Nicht gefunden");
  });
});

describe("teileDateien", () => {
  it("gibt dem Browser nur die Dateien", async () => {
    const share = vi.fn(async () => {});
    expect(await teileDateien([pdf], false, { share })).toBe("fertig");
    expect(share).toHaveBeenCalledWith({ files: [pdf] });
  });

  it("nimmt Abbrechen nicht als Fehler", async () => {
    expect(await teileDateien([pdf], false, { share: abgelehnt("AbortError") })).toBe("fertig");
  });

  it("bittet um einen neuen Tipp, wenn der erste nicht mehr gilt", async () => {
    const share = abgelehnt("NotAllowedError");
    expect(await teileDateien([pdf], false, { share, userActivation: { isActive: false } })).toBe("bereit");
    // Ältere Safari kennen userActivation nicht
    expect(await teileDateien([pdf], false, { share })).toBe("bereit");
  });

  it("meldet eine Datei, die der Browser nicht teilt, statt endlos nach einem Tipp zu fragen", async () => {
    const share = abgelehnt("NotAllowedError");
    expect(await teileDateien([pdf], false, { share, userActivation: { isActive: true } })).toBe("gesperrt");
    expect(await teileDateien([pdf], true, { share })).toBe("gesperrt");
  });

  it("wirft jeden anderen Fehler", async () => {
    await expect(teileDateien([pdf], false, { share: abgelehnt("DataError") })).rejects.toThrow();
  });
});
