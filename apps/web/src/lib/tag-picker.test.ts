import { describe, expect, it } from "vitest";
import { createProblem, removeTag, sameTagSet, tagIds, tagNames, tagRows, tagsInRow, toggleMessage, toggleTag } from "./tag-picker.ts";

const tags = [
  { id: "1", name: "Messe", uses: 2 },
  { id: "2", name: "Messebau", uses: 0 },
  { id: "3", name: "Stammkunde", uses: 5 },
];

describe("tagRows", () => {
  it("zeigt ohne Suche alle von A bis Z mit Haken am Gewählten", () => {
    const { rows, create } = tagRows({ tags, value: ["stammkunde"], query: "" });
    expect(rows.map((r) => [r.name, r.checked])).toEqual([
      ["Messe", false],
      ["Messebau", false],
      ["Stammkunde", true],
    ]);
    expect(create).toBeNull();
  });

  it("bietet „anlegen“ nur ohne gleichnamigen Tag an und stellt den genauen Treffer vor", () => {
    expect(tagRows({ tags, value: [], query: "mess" }).create).toBe("mess");
    const exact = tagRows({ tags, value: [], query: "MESSE" });
    expect(exact.create).toBeNull();
    expect(exact.rows[0]?.name).toBe("Messe");
    expect(tagRows({ tags, value: [], query: "bau" }).rows.map((r) => r.name)).toEqual(["Messebau"]);
  });

  it("führt neu getippte, noch nicht gespeicherte Tags mit, damit man sie abwählen kann", () => {
    const { rows, create } = tagRows({ tags, value: ["Neu im Team"], query: "neu" });
    expect(rows).toEqual([{ key: "neu:neu im team", name: "Neu im Team", checked: true }]);
    expect(create).toBe("neu");
    expect(tagRows({ tags, value: ["Neu im Team"], query: "neu im team" }).create).toBeNull();
  });

  it("zeigt im Filter nur Tags mit Einträgen und den gewählten, ohne anzulegen", () => {
    const { rows } = tagRows({ tags: [...tags, { id: "4", name: "Leer", uses: 0 }], value: ["Leer"], query: "", filter: true });
    expect(rows.map((r) => r.name)).toEqual(["Leer", "Messe", "Stammkunde"]);
    expect(tagRows({ tags, value: [], query: "neu", filter: true }).create).toBeNull();
  });

  it("bietet keinen ungültigen Namen zum Anlegen an und sagt warum", () => {
    expect(tagRows({ tags, value: [], query: "a, b" }).create).toBeNull();
    expect(createProblem("a, b")).toMatch(/Komma/);
    expect(createProblem("   ")).toBeNull();
  });
});

describe("Wahl ändern", () => {
  it("schaltet an und aus, ohne Rücksicht auf Groß- und Kleinschreibung", () => {
    expect(toggleTag(["Messe"], " stammkunde ")).toEqual(["Messe", "stammkunde"]);
    expect(toggleTag(["Messe", "Stammkunde"], "MESSE")).toEqual(["Stammkunde"]);
    expect(removeTag(["Messe", "Stammkunde"], "stammkunde")).toEqual(["Messe"]);
  });

  it("sagt an, was geschah", () => {
    expect(toggleMessage([], "Messe")).toBe("Tag „Messe“ ausgewählt");
    expect(toggleMessage(["Messe"], "Messe")).toBe("Tag „Messe“ entfernt");
    expect(toggleMessage([], " Neu ", true)).toBe("Tag „Neu“ neu, ausgewählt");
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

  it("vergleicht Tags als Menge, ohne Reihenfolge und Schreibweise", () => {
    expect(sameTagSet(["Messe", "Stammkunde"], ["stammkunde", "Messe"])).toBe(true);
    expect(sameTagSet(["Messe"], ["Messe", "Agentur"])).toBe(false);
    expect(sameTagSet([], [])).toBe(true);
  });
});
