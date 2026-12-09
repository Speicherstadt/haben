import { describe, expect, it } from "vitest";
import { centSpaltenOhneBigint } from "./pruefen.ts";

const spalte = (ausdruck: string) => centSpaltenOhneBigint(`const t = pgTable("t", { betrag: ${ausdruck} });`);

describe("Cent-Spalten als bigint mit mode: number", () => {
  it.each([
    ['integer("betrag").$type<Cents>()', "integer"],
    ['integer("betrag").notNull().default(0).$type<Cents>()', "integer"],
    ['smallint("betrag").$type<Cents>()', "smallint"],
    ['numeric("betrag").$type<Cents | null>()', "numeric"],
    ['integer("betrag").$type<Cents[]>()', "integer"],
    // bigint ohne mode: "number" gäbe den Wert als Text zurück
    ['bigint("betrag").$type<Cents>()', "bigint"],
    ['bigint("betrag", { mode: "bigint" }).$type<Cents>()', "bigint"],
  ])("meldet %s", (ausdruck, wurzel) => {
    expect(spalte(ausdruck)).toEqual([{ start: expect.any(Number), wurzel, mode: false }]);
  });

  it.each([
    ['bigint("betrag", { mode: "number" }).$type<Cents>()', "bigint"],
    ['bigint("betrag", { mode: "number" }).notNull().default(0).$type<Cents>()', "bigint"],
    // Andere Einheiten und Spalten ohne Einheit prüft diese Regel nicht
    ['integer("menge").$type<Millis>()', "Millis"],
    ['integer("anzahl")', "ohne $type"],
  ])("lässt %s zu (%s)", (ausdruck) => {
    expect(spalte(ausdruck)).toEqual([]);
  });

  it("lässt ein jsonb mit Cent-Beträgen darin zu: Die Spalte ist JSON, nicht Cent", () => {
    const code = `const t = pgTable("t", { lines: jsonb("lines").$type<{ year: number; amount: Cents }[]>().notNull().default([]) });`;
    expect(centSpaltenOhneBigint(code)).toEqual([]);
  });
});
