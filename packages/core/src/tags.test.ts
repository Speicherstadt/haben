import { describe, expect, it } from "vitest";
import { findTag, sameTag, searchTags, sortTags, TAG_NAME_MAX, tagName, tagNameProblem } from "./tags.ts";

const tag = (name: string, id = name) => ({ id, name });

describe("tagName", () => {
  it("nimmt Leerraum an den Enden weg und lässt innen je ein Leerzeichen", () => {
    expect(tagName("  Messe \t 2026 \n")).toBe("Messe 2026");
  });

  it("nimmt das „#“ davor weg, auch mehrere und ein Leerzeichen danach", () => {
    expect(tagName("#Stammkunde")).toBe("Stammkunde");
    expect(tagName("## Stammkunde")).toBe("Stammkunde");
    // Angeglichen bleibt angeglichen: ein zweiter Durchlauf ändert nichts mehr
    expect(tagName("# #VIP")).toBe("VIP");
    expect(tagName(tagName("# #VIP"))).toBe("VIP");
    expect(tagName("C#")).toBe("C#");
  });
});

describe("tagNameProblem", () => {
  it("lässt einen Namen bis zur Grenze zu, gezählt in Zeichen", () => {
    expect(tagNameProblem("a".repeat(TAG_NAME_MAX))).toBeNull();
    // Ein Emoji ist ein Zeichen, aber zwei UTF-16-Einheiten
    expect(tagNameProblem("🎉".repeat(TAG_NAME_MAX))).toBeNull();
    expect(tagNameProblem("a".repeat(TAG_NAME_MAX + 1))).toBe("Ein Tag hat höchstens 40 Zeichen.");
  });

  it("verlangt einen Namen und lehnt Kommas ab", () => {
    expect(tagNameProblem("")).toBe("Der Tag braucht einen Namen.");
    expect(tagNameProblem("Messe, Hamburg")).toMatch(/kein Komma/);
  });
});

describe("sameTag und findTag", () => {
  it("vergleicht ohne Groß- und Kleinschreibung und ohne Leerraum", () => {
    expect(sameTag("Messe", " messe ")).toBe(true);
    expect(sameTag("Messe", "Messen")).toBe(false);
    expect(sameTag("", " ")).toBe(false);
  });

  it("findet den Tag, der genau so heißt", () => {
    const tags = [tag("Messe"), tag("Messebau")];
    expect(findTag(tags, "MESSE")?.name).toBe("Messe");
    expect(findTag(tags, "Mess")).toBeUndefined();
  });
});

describe("sortTags", () => {
  it("sortiert von A bis Z mit Umlauten und Zahlen der Größe nach", () => {
    const sorted = sortTags([tag("Projekt 10"), tag("Zulieferer"), tag("Äpfel"), tag("Projekt 2"), tag("apfel")]);
    expect(sorted.map((t) => t.name)).toEqual(["apfel", "Äpfel", "Projekt 2", "Projekt 10", "Zulieferer"]);
  });
});

describe("searchTags", () => {
  const tags = [tag("Großkunde"), tag("Kunde Nord"), tag("Bäckerei"), tag("Stammkunde")];

  it("zeigt ohne Suchtext alle von A bis Z", () => {
    expect(searchTags(tags, " ").map((t) => t.name)).toEqual(["Bäckerei", "Großkunde", "Kunde Nord", "Stammkunde"]);
  });

  it("stellt Treffer am Anfang vor die übrigen", () => {
    expect(searchTags(tags, "kunde").map((t) => t.name)).toEqual(["Kunde Nord", "Großkunde", "Stammkunde"]);
  });

  it("findet ohne Umlaute und mit „ss“ für „ß“, auch mit „#“ davor", () => {
    expect(searchTags(tags, "backerei").map((t) => t.name)).toEqual(["Bäckerei"]);
    expect(searchTags(tags, "#grosskunde").map((t) => t.name)).toEqual(["Großkunde"]);
  });
});
