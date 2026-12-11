import { describe, expect, it } from "vitest";
import { datumFehler, emailFehler, mitZeigen, monatFehler, zeigt, type Zeigen } from "./use-submit-check.ts";

describe("datumFehler", () => {
  it("meldet ein leeres Feld", () => {
    expect(datumFehler("", "2026-01-01", "2026-11-14")).toBe("Datum fehlt.");
    expect(datumFehler("", "2026-01-01", "2026-11-14", "Lieferdatum")).toBe("Lieferdatum fehlt.");
  });

  it("nimmt die Grenzen selbst noch an", () => {
    expect(datumFehler("2026-01-01", "2026-01-01", "2026-11-14")).toBeNull();
    expect(datumFehler("2026-11-14", "2026-01-01", "2026-11-14")).toBeNull();
  });

  it("nennt den erlaubten Zeitraum, wenn der Tag davor oder danach liegt", () => {
    const text = "Datum muss zwischen dem 01.01.2026 und dem 14.11.2026 liegen.";
    expect(datumFehler("2025-12-31", "2026-01-01", "2026-11-14")).toBe(text);
    expect(datumFehler("2026-11-15", "2026-01-01", "2026-11-14")).toBe(text);
  });
});

describe("monatFehler", () => {
  it("meldet ein leeres Feld", () => {
    expect(monatFehler("", "2026-01", "2026-11")).toBe("Monat fehlt.");
  });

  it("nimmt Monate innerhalb der Grenzen an", () => {
    expect(monatFehler("2026-01", "2026-01", "2026-11")).toBeNull();
    expect(monatFehler("2026-11", "2026-01", "2026-11")).toBeNull();
  });

  it("nennt die erlaubten Monate mit Namen", () => {
    expect(monatFehler("2025-12", "2026-01", "2026-11")).toBe("Monat muss zwischen Januar 2026 und November 2026 liegen.");
    expect(monatFehler("2026-12", "2026-01", "2026-01", "Leistungsmonat")).toBe("Leistungsmonat muss Januar 2026 sein.");
  });
});

describe("emailFehler", () => {
  it("lässt leer und gültige Adressen durch, auch mit Leerzeichen am Rand", () => {
    for (const value of ["", "rechnung@mustermann.example", "  a@b.example "]) expect(emailFehler(value), value).toBeNull();
  });

  it("meldet, was der Server mit z.email() ablehnt", () => {
    for (const value of ["rechnung", "a@b", "a b@c.example"]) expect(emailFehler(value), value).toBe("E-Mail-Adresse ist ungültig.");
  });
});

describe("mitZeigen", () => {
  type Key = "kunde" | "pos-1-menge" | "pos-2-menge" | "pos-3-menge";
  const sichtbar = (shown: Zeigen<Key>) => (["kunde", "pos-1-menge", "pos-2-menge", "pos-3-menge"] as const).filter((key) => zeigt(shown, key));

  it("zeigt vor dem ersten Druck nur die geprüften Schlüssel", () => {
    expect(sichtbar(mitZeigen<Key>(false, ["pos-2-menge"]))).toEqual(["pos-2-menge"]);
  });

  // #2110: Eine danach angefügte Position (pos-3) meldet nicht sofort, nur weil sie beim Prüfen noch nicht da war
  it("zeigt keine Schlüssel, die erst später dazukommen", () => {
    expect(zeigt(mitZeigen<Key>(false, ["pos-2-menge"]), "pos-3-menge")).toBe(false);
    expect(zeigt(mitZeigen<Key>({ nur: ["pos-1-menge"] }, ["pos-2-menge"]), "pos-3-menge")).toBe(false);
  });

  // #2110: „Als Artikel speichern“ an einer Position räumt die Fehler eines gescheiterten Festschreibens nicht ab
  it("lässt sichtbare Fehler stehen", () => {
    expect(sichtbar(mitZeigen<Key>({ ohne: [] }, ["pos-2-menge"]))).toEqual(["kunde", "pos-1-menge", "pos-2-menge", "pos-3-menge"]);
    expect(sichtbar(mitZeigen<Key>({ ohne: ["kunde", "pos-2-menge"] }, ["pos-2-menge"]))).toEqual(["pos-1-menge", "pos-2-menge", "pos-3-menge"]);
    expect(sichtbar(mitZeigen<Key>({ nur: ["pos-1-menge"] }, ["pos-2-menge"]))).toEqual(["pos-1-menge", "pos-2-menge"]);
  });
});
