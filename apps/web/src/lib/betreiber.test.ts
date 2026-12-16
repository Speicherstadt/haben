import { describe, expect, it } from "vitest";
import { betreiberLinks } from "./betreiber.ts";

describe("betreiberLinks", () => {
  it("nennt nur die gesetzten Links, in der Reihenfolge Support, Impressum, Datenschutz", () => {
    expect(betreiberLinks({ name: null, supportUrl: null, impressumUrl: "https://a.example/i", datenschutzUrl: "https://a.example/d" })).toEqual([
      { text: "Impressum", url: "https://a.example/i" },
      { text: "Datenschutz", url: "https://a.example/d" },
    ]);
  });

  it("lässt jede Adresse ohne https:// weg", () => {
    expect(betreiberLinks({ name: "X", supportUrl: "javascript:alert(1)", impressumUrl: "http://a.example", datenschutzUrl: "//a.example" })).toEqual([]);
  });
});
