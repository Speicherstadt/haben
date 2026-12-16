import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SchriftFehler, schriftInfo, typographicFamily } from "./schrift-info.ts";
import { TESTSCHRIFT_FAMILIE, testschrift } from "./testschrift.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

const font = (file: string) => new Uint8Array(readFileSync(join(PACKAGE_DIR, "fonts", file)));

describe("schriftInfo", () => {
  it("liest Familie und Schnitt aus der Tabelle name", () => {
    expect(schriftInfo(font("Inter-SemiBoldItalic.ttf"))).toMatchObject({ family: "Inter", style: "SemiBold Italic" });
    expect(schriftInfo(testschrift({ schnitt: "Italic" }))).toEqual({ family: TESTSCHRIFT_FAMILIE, style: "Italic", embeddingRestricted: false });
    // Wie Typst aus Name-ID 1, nicht aus der typografischen Familie (ID 16): „SmBld“ kürzt Typst nicht
    expect(schriftInfo(testschrift({ schnitt: "SemiBold" })).family).toBe(`${TESTSCHRIFT_FAMILIE} SmBld`);
    expect(schriftInfo(font("IBMPlexSans-SemiBold.ttf")).family).toBe("IBM Plex Sans SmBld");
  });

  it("lehnt eine Schrift ab, die jedes Einbetten verbietet: Typst setzt mit ihr kein PDF/A", () => {
    expect(() => schriftInfo(testschrift({ fsType: 0x0002 }))).toThrow(/verbietet/);
  });

  it("meldet, wenn die Datei das Einbetten einschränkt", () => {
    // Bit 9: nur Bitmaps, keine Konturen; Bit 8: nicht unterteilen. Typst bettet Konturen und nur die benutzten Zeichen ein
    expect(schriftInfo(testschrift({ fsType: 0x0200 })).embeddingRestricted).toBe(true);
    expect(schriftInfo(testschrift({ fsType: 0x0108 })).embeddingRestricted).toBe(true);
    // Ältere OS/2-Versionen: mehrere Bits 0 bis 3, das am wenigsten einschränkende gilt (0x000A ist bearbeitbar)
    for (const erlaubt of [0x0000, 0x0004, 0x0008, 0x000a]) expect(schriftInfo(testschrift({ fsType: erlaubt })).embeddingRestricted).toBe(false);
  });

  it("lehnt WOFF, Sammlungen und andere Dateien mit Begründung ab", () => {
    const mit = (magic: string) => new Uint8Array([...new TextEncoder().encode(magic), ...new Uint8Array(40)]);
    expect(() => schriftInfo(mit("wOF2"))).toThrow(/WOFF/);
    expect(() => schriftInfo(mit("ttcf"))).toThrow(/Schriftsammlungen/);
    expect(() => schriftInfo(mit("%PDF"))).toThrow(SchriftFehler);
    expect(() => schriftInfo(new Uint8Array(3))).toThrow(SchriftFehler);
  });

  it("lehnt eine leere Tabelle name am Dateiende mit Begründung ab statt mit einem Lesefehler", () => {
    const kopf = new DataView(new ArrayBuffer(28));
    kopf.setUint32(0, 0x00010000);
    kopf.setUint16(4, 1);
    new Uint8Array(kopf.buffer).set(new TextEncoder().encode("name"), 12);
    kopf.setUint32(20, 28);
    kopf.setUint32(24, 0);
    expect(() => schriftInfo(new Uint8Array(kopf.buffer))).toThrow(SchriftFehler);
  });

  it("lehnt eine Schrift ohne Tabelle name ab, auch wenn das Verzeichnis über das Ende zeigt", () => {
    const kaputt = testschrift().slice(0, 400);
    expect(() => schriftInfo(kaputt)).toThrow(/name/);
  });
});

describe("typographicFamily (Typst 0.14.2, typst-library/src/text/font/book.rs)", () => {
  it.each([
    ["Roboto Flex", "Roboto Flex"],
    ["Inter SemiBold", "Inter"],
    ["Source Sans 3 Light", "Source Sans 3"],
    ["IBM Plex Sans SmBld", "IBM Plex Sans SmBld"],
    ["Hausschrift-ExtraBold", "Hausschrift"],
    ["Hausschrift Condensed Light", "Hausschrift"],
    ["Hausschriftbold", "Hausschriftbold"],
    ["  .Hausschrift Medium ", "Hausschrift"],
  ])("%s → %s", (name, family) => {
    expect(typographicFamily(name)).toBe(family);
  });
});
