import { describe, expect, it } from "vitest";
import type { OwnAccountChoice } from "./EigenesKontoWahl.tsx";
import { ausWahl, gruppeMitKonten, kategorienMitKonten, wahlWert } from "./KategorieMitKonten.ts";

const kategorien = [
  { value: "software", label: "Software und Lizenzen (4964)" },
  { value: "telefon", label: "Telefon (4920)" },
];
const konten: OwnAccountChoice[] = [
  { id: "a", account: "4926", name: "Telefon: Mobilfunk", parentCategory: "telefon", archived: false },
  { id: "b", account: "4927", name: "Telefon: Festnetz", parentCategory: "telefon", archived: true },
];

describe("Eigene Konten in der Auswahl der Kategorie (#270)", () => {
  it("stehen direkt unter ihrer Kategorie, ein archiviertes nur, wenn es gewählt ist", () => {
    const labels = kategorienMitKonten(kategorien, konten, "").map((c) => c.label);
    expect(labels).toHaveLength(3);
    expect(labels[labels.indexOf("Telefon (4920)") + 1]).toBe("Telefon: Mobilfunk (4926)");
    expect(kategorienMitKonten(kategorien, konten, "b").map((c) => c.label)).toContain("Telefon: Festnetz (4927) (archiviert)");
  });

  it("ein Konto bringt seine Kategorie mit, eine Kategorie setzt das Konto zurück", () => {
    const mobilfunk = kategorienMitKonten(kategorien, konten, "").find((c) => c.label.startsWith("Telefon: Mobilfunk"));
    expect(ausWahl(mobilfunk!.value, konten)).toEqual({ category: "telefon", ownAccountId: "a" });
    expect(ausWahl("telefon", konten)).toEqual({ category: "telefon", ownAccountId: "" });
    expect(wahlWert("telefon", "a")).toBe(mobilfunk!.value);
    expect(wahlWert("telefon", "")).toBe("telefon");
    // Ein gelöschtes Konto: nichts gewählt statt einer Kategorie ohne Konto
    expect(ausWahl("konto:weg", konten)).toEqual({ category: "", ownAccountId: "" });
  });

  it("nennt unter einem Konto die Kategorie, zu der es gehört", () => {
    const gruppe = gruppeMitKonten(kategorien, konten);
    expect(gruppe(wahlWert("telefon", "a"))).toBe("Eigenes Konto zu Telefon (4920)");
    expect(gruppe("telefon")).toBe("Büro und IT");
  });
});
