import { describe, expect, it } from "vitest";
import { splitCsv } from "./csv.ts";
import { decodeText, HALF_CHARACTER } from "./decode.ts";

describe("splitCsv: womit der Text aufhört (#4420)", () => {
  it.each([
    ["Zeilenumbruch", '"a";"b"\n', "line-break"],
    ["offenes Anführungszeichen", '"a";"b', "open-quote"],
    ["geschlossenes Anführungszeichen", '"a";"b"', "closed-quote"],
    ["Feld ohne Anführungszeichen", "a;b", "field"],
    ["leere letzte Spalte, wo sonst immer Anführungszeichen stehen", '"a";"b"\n"c";', "missing-field"],
    ["dasselbe mit einer leeren Zeile dazwischen", '"a";"b"\n\n"c";', "missing-field"],
    ["leere letzte Spalte in der einzigen Zeile", '"a";"b";', "field"],
    ["leere letzte Spalte hinter einer weiteren leeren", '"a";"b"\n"c";;', "field"],
  ])("%s", (_fall, text, end) => {
    expect(splitCsv(text, ";").end).toBe(end);
  });
});

describe("decodeText: Datei, die mitten in einem Zeichen aufhört (#4420)", () => {
  const utf8 = (text: string) => new TextEncoder().encode(text);

  it("bleibt UTF-8, wenn davor ein Umlaut steht", () => {
    expect(decodeText(utf8("Müller Ä").slice(0, -1))).toBe(`Müller ${HALF_CHARACTER}`);
  });

  it("liest ohne Umlaut davor das letzte Byte als Zeichen aus Windows-1252", () => {
    expect(decodeText(new Uint8Array([...utf8("GARTENB"), 0xc4]))).toBe("GARTENBÄ");
  });
});
