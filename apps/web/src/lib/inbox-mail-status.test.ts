import { describe, expect, it } from "vitest";
import { inboxMailStatus } from "./inbox-mail-status.ts";

const mail = { documentIds: [], skipped: [], duplicates: 0, direction: "eingang" } satisfies Parameters<typeof inboxMailStatus>[0];

describe("inboxMailStatus: Was aus einer abgerufenen Mail wurde", () => {
  it("nennt neben angelegten Belegen auch, was fehlt und warum (#4424)", () => {
    expect(inboxMailStatus({ ...mail, documentIds: ["a"] })).toEqual({ tone: "ok", text: "1 Beleg", reasons: [] });
    expect(inboxMailStatus({ ...mail, documentIds: ["a", "b"], skipped: ["x.pdf: leer", "y.zip: Format"] })).toEqual({
      tone: "warn",
      text: "2 Belege",
      detail: "Rest übersprungen",
      reasons: ["x.pdf: leer", "y.zip: Format"],
    });
  });

  it("unterscheidet gescheitert, übersprungen und schon vorhanden", () => {
    expect(inboxMailStatus({ ...mail, skipped: ["Verarbeitung fehlgeschlagen: Speicher voll"] })).toEqual({
      tone: "danger",
      text: "Fehlgeschlagen",
      reasons: ["Speicher voll"],
    });
    expect(inboxMailStatus({ ...mail, skipped: ["x.pdf: leer"] })).toEqual({ tone: "warn", text: "Übersprungen", reasons: ["x.pdf: leer"] });
    // Hier fehlt nichts
    expect(inboxMailStatus({ ...mail, skipped: ["keine Anhänge"] })).toEqual({ tone: "neutral", text: "Übersprungen", reasons: ["keine Anhänge"] });
    expect(inboxMailStatus({ ...mail, duplicates: 1 })).toEqual({ tone: "neutral", text: "Schon vorhanden", reasons: [] });
  });

  it("nennt aus dem Ausgangsordner, was auf „Übernehmen“ wartet", () => {
    expect(inboxMailStatus({ ...mail, direction: "ausgang" })).toEqual({ tone: "ok", text: "Zum Übernehmen", reasons: [] });
  });
});
