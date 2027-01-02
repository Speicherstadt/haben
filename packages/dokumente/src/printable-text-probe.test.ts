import { expect, it, vi } from "vitest";

const gesetzt = vi.hoisted((): string[] => []);
vi.mock("./satz.ts", async (original) => ({
  ...(await original<typeof import("./satz.ts")>()),
  characterInPdf: async (character: string) => {
    gesetzt.push(character);
    return !["東", "👩", "🚀"].includes(character);
  },
}));

const { unprintableCharacter } = await import("./printable-text.ts");

// Der Text kommt aus fremden Dateien: Die Probe darf nicht von seiner Länge abhängen, denn auf sie wartet die Übernahme (#4418)
it("die Probe setzt nie den Text, nur einzelne Zeichen, und jedes nur einmal", async () => {
  expect(await unprintableCharacter("ש ★ ".repeat(500))).toBeNull();
  expect(await unprintableCharacter("★ ש\u05b8 東京")).toBe("東");
  expect(await unprintableCharacter("東")).toBe("東");
  expect(gesetzt).toEqual(["ש", "★", "東"]);
});

// Mit nachgestellter Probe, weil manche Rechner eine Systemschrift mit Emojis haben (die CI), das Release-Image aber keine
it("nennt ein zusammengesetztes Emoji ganz, nicht nur sein erstes Zeichen", async () => {
  expect(await unprintableCharacter("Crew ★ 👩‍🚀 東")).toBe("👩‍🚀");
});
