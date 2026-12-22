import { describe, expect, it } from "vitest";
import { createProblem, newTag, sameTagSet, tagEntry, tagHits, tagIds, tagNames, tagsInRow } from "./tag-combobox.ts";

const tags = [
  { id: "1", name: "Messe", uses: 2 },
  { id: "2", name: "Messebau", uses: 0 },
  { id: "3", name: "Stammkunde", uses: 5 },
];

const labels = (search: Parameters<typeof tagHits>[0]) => tagHits(search).map((entry) => entry.label);

describe("Treffer und neue Tags", () => {
  it("zeigt ohne Suche alle von A bis Z; der Eintrag zum gewählten Namen ist der vorhandene Tag", () => {
    expect(labels({ tags, value: ["stammkunde"], query: "" })).toEqual(["Messe", "Messebau", "Stammkunde"]);
    expect(tagEntry(tags, "stammkunde").key).toBe("3");
    expect(newTag({ tags, value: [], query: "" })).toBeNull();
  });

  it("bietet „anlegen“ nur ohne gleichnamigen Tag an und stellt den genauen Treffer vor", () => {
    expect(newTag({ tags, value: [], query: " #mess " })?.label).toBe("mess");
    expect(newTag({ tags, value: [], query: "MESSE" })).toBeNull();
    expect(labels({ tags, value: [], query: "MESSE" })[0]).toBe("Messe");
    expect(labels({ tags, value: [], query: "bau" })).toEqual(["Messebau"]);
  });

  it("führt neu getippte, noch nicht gespeicherte Tags mit, damit man sie abwählen kann", () => {
    const value = ["Neu im Team"];
    expect(tagHits({ tags, value, query: "neu" })).toEqual([{ key: "neu:neu im team", label: "Neu im Team" }]);
    expect(newTag({ tags, value, query: "neu" })?.label).toBe("neu");
    expect(newTag({ tags, value, query: "neu im team" })).toBeNull();
  });

  it("zeigt im Filter nur Tags mit Einträgen und den gewählten", () => {
    expect(labels({ tags: [...tags, { id: "4", name: "Leer", uses: 0 }], value: ["Leer"], query: "", filter: true })).toEqual(["Leer", "Messe", "Stammkunde"]);
  });

  it("bietet keinen ungültigen Namen zum Anlegen an und sagt warum", () => {
    expect(newTag({ tags, value: [], query: "a, b" })).toBeNull();
    expect(createProblem("a, b")).toMatch(/Komma/);
    expect(createProblem("   ")).toBeNull();
  });

  it("hält Tags auseinander, die nur JavaScript gleich klein schreibt (Schluss-Sigma)", () => {
    const griechisch = [
      { id: "a", name: "ΟΔΟΣ" },
      { id: "b", name: "οδος" },
    ];
    expect([tagEntry(griechisch, "ΟΔΟΣ").key, tagEntry(griechisch, "οδος").key]).toEqual(["a", "b"]);
    expect(tagIds(griechisch, ["οδος"])).toEqual(["b"]);
    expect(tagHits({ tags: griechisch, value: [], query: "οδος" })[0]?.key).toBe("b");
    // Einen der beiden abzunehmen ist eine Änderung, sonst käme er nach dem Speichern wieder
    expect(sameTagSet(["ΟΔΟΣ", "οδος"], ["ΟΔΟΣ"])).toBe(false);
  });
});

describe("tagsInRow", () => {
  const many = ["E", "D", "C", "B", "A"].map((name) => ({ id: name, name }));

  it("zeigt höchstens drei und zählt den Rest", () => {
    const { shown, more } = tagsInRow(many);
    expect(shown.map((t) => t.name)).toEqual(["A", "B", "C"]);
    expect(more.map((t) => t.name)).toEqual(["D", "E"]);
  });

  it("zeigt vier ganz statt drei und „+1“", () => {
    expect(tagsInRow(many.slice(1)).more).toEqual([]);
  });
});

describe("ids und Namen für die Adresse", () => {
  it("übersetzt in beide Richtungen und lässt Unbekanntes weg", () => {
    expect(tagIds(tags, ["messe", "Neu"])).toEqual(["1"]);
    expect(tagNames(tags, ["3", "weg"])).toEqual(["Stammkunde"]);
  });

  it("vergleicht Tags als Menge, ohne Reihenfolge", () => {
    expect(sameTagSet(["Messe", "Stammkunde"], ["Stammkunde", "Messe"])).toBe(true);
    expect(sameTagSet(["Messe"], ["Messe", "Agentur"])).toBe(false);
    expect(sameTagSet([], [])).toBe(true);
  });
});
