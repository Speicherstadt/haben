import { describe, expect, it } from "vitest";
import { defaultFetchFrom, fetchFromForConnect, storedFetchFrom } from "./bank-connect.ts";

describe("Umsätze abrufen ab", () => {
  it("steht anfangs auf dem Jahresbeginn", () => {
    expect(defaultFetchFrom("2026-11-02")).toBe("2026-01-01");
  });

  it("schickt die Vorgabe nicht mit: dann schließt der Abruf nahtlos an Umsätze aus einer Datei an, auch aus dem Vorjahr", () => {
    expect(fetchFromForConnect("2026-01-01", "2026-11-02")).toBeNull();
    expect(fetchFromForConnect("", "2026-11-02")).toBeNull();
  });

  it("schickt einen selbst gewählten Tag mit (Umzug unter dem Jahr)", () => {
    expect(fetchFromForConnect("2026-11-01", "2026-11-02")).toBe("2026-11-01");
    expect(fetchFromForConnect("2025-12-01", "2026-11-02")).toBe("2025-12-01");
  });

  describe("bei „Zugang ändern“", () => {
    const abgerufen = (fetchFrom?: string) => ({ syncedTo: "2026-10-20", fetchFrom });
    const offen = (fetchFrom?: string) => ({ syncedTo: null, fetchFrom });
    it.each([
      ["der gespeicherte Tag", [abgerufen("2026-07-01")], "2026-07-01"],
      ["ohne gespeicherten der Jahresbeginn", [abgerufen(), offen()], "2026-01-01"],
      ["ohne Konten der Jahresbeginn", [], "2026-01-01"],
      ["der Tag des Kontos, das noch nicht abgerufen ist", [abgerufen("2026-07-01"), offen("2026-03-01")], "2026-03-01"],
      ["der Jahresbeginn, wenn er für dieses Konto gilt", [abgerufen("2026-07-01"), offen()], "2026-01-01"],
      ["bei verschiedenen der früheste", [abgerufen("2026-09-01"), abgerufen("2026-07-01")], "2026-07-01"],
      ["der Jahresbeginn, wenn ein Konto ohne gewählten Tag dabei ist", [abgerufen("2026-09-01"), abgerufen()], "2026-01-01"],
      [
        "nicht der Tag, der nur aus vorhandenen Umsätzen folgt",
        [abgerufen("2026-07-01"), { ...offen("2026-03-01"), fetchFromDerived: true as const }],
        "2026-07-01",
      ],
      ["nicht der Tag eines Kontos ohne Abruf", [abgerufen("2026-07-01"), { ...offen("2026-10-01"), ohneAbruf: true }], "2026-07-01"],
    ])("%s", (_fall, konten, erwartet) => {
      expect(storedFetchFrom(konten, "2026-11-02")).toBe(erwartet);
    });
  });
});
