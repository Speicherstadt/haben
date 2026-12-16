import { describe, expect, it } from "vitest";
import { uploadNotice } from "./schriften-meldungen.ts";

const schnitt = (style: string, embeddingRestricted = false) => ({ family: "Hausschrift", style, embeddingRestricted });

describe("uploadNotice", () => {
  it("nennt alle Schnitte und die Familie einmal", () => {
    expect(uploadNotice([schnitt("Regular"), schnitt("Bold")], [])).toEqual({
      tone: "ok",
      text: "Hochgeladen: Hausschrift Regular, Hausschrift Bold. Im Layout heißt die Familie „Hausschrift“.",
    });
  });

  it("weist auf ein Einbettungsverbot und auf abgelehnte Dateien hin", () => {
    const notice = uploadNotice([schnitt("Regular"), schnitt("Bold", true)], ["alt.woff: WOFF ist ein Format für Webseiten."]);
    expect(notice?.tone).toBe("info");
    expect(notice?.text).toContain("schränkt der Hersteller das Einbetten ein bei Hausschrift Bold");
    expect(notice?.text).toContain("Nicht hochgeladen: alt.woff: WOFF");
  });

  it("ist ein Fehler, wenn keine Datei hochgeladen wurde", () => {
    expect(uploadNotice([], ["a.ttf: Die Datei ist leer."])).toEqual({ tone: "danger", text: "Nicht hochgeladen: a.ttf: Die Datei ist leer." });
  });
});
