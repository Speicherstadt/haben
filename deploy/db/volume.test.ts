import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { oeffnen, pruefeVolume } from "./volume.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "haben-db-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it("erkennt ein frisches Volume mit lost+found und wartet auf die ausdrückliche Initialisierung", () => {
  mkdirSync(join(base, "lost+found"));
  expect(pruefeVolume(base).neu).toBe(true);
  expect(readdirSync(base)).toEqual(["lost+found"]);
});

it.each(["19", "PG_VERSION", ".angefangen"])("überdeckt keinen bestehenden Datenbestand mit %s", (name) => {
  writeFileSync(join(base, name), "Probe");
  expect(() => pruefeVolume(base)).toThrow("Vorhandener Datenbestand");
  expect(readdirSync(base)).toEqual([name]);
});

it("erkennt eine unvollständige Einrichtung und legt kein neues Abbild darüber", () => {
  mkdirSync(join(base, ".haben-luks"));
  expect(() => pruefeVolume(base)).toThrow();
  expect(readdirSync(join(base, ".haben-luks"))).toEqual([]);
});

it("folgt keinem fremden Pfad für das Abbild", () => {
  const ordner = join(base, ".haben-luks");
  mkdirSync(ordner);
  symlinkSync("/dev/null", join(ordner, "postgres.luks"));
  expect(() => pruefeVolume(base)).toThrow("Unerwarteter Pfad");
});

function volumeMitSchluesselplaetzen(size: number) {
  const { ziel, datei, plaetze } = pruefeVolume(base);
  mkdirSync(ziel, { recursive: true });
  writeFileSync(datei, "");
  writeFileSync(plaetze, Buffer.alloc(size));
}

it.each([0, 8193])("lehnt ungültige Schlüsselplätze mit %i Bytes schon vor dem Öffnen ab", (size) => {
  volumeMitSchluesselplaetzen(size);
  expect(() => pruefeVolume(base)).toThrow("Ungültige Größe der Schlüsselplätze");
});

const uuid = "00000000-0000-0000-0000-000000000001";
const schliessen = vi.fn();
let info: { status: number | null; error?: Error };
let abhaengigkeiten: string;
// Eine Nummer, die es auf keinem Rechner gibt: Der Knoten fehlt wie in einem neuen Container.
const LOOP = 900_000;
const knoten = new Set<number>();
let istLuks: boolean;
/** Bricht den Befehl ab, dessen Name und erstes Argument so beginnen. */
let scheitert: string | undefined;
const aufrufe: string[] = [];

vi.mock("node:child_process", () => ({
  spawnSync(name: string, args: string[]) {
    aufrufe.push([name, ...args].join(" "));
    if (name === "mountpoint") return { status: 1 };
    return args[0] === "isLuks" ? { status: istLuks ? 0 : 1 } : info;
  },
  execFileSync(name: string, args: string[]) {
    const aufruf = [name, ...args].join(" ");
    aufrufe.push(aufruf);
    if (scheitert && aufruf.startsWith(scheitert)) throw new Error(scheitert);
    if (name === "cryptsetup" && args[0] === "luksUUID") return uuid;
    if (name === "cryptsetup" && args[0] === "close" && args[1] !== "--deferred") {
      schliessen(args[1]);
      return "";
    }
    if (name === "mknod") {
      knoten.add(Number(args[5]));
      return "";
    }
    if (name === "losetup" && args[0] === "--find") return `/dev/loop${LOOP} (lost)\n`;
    // Ohne Knoten kann losetup das Gerät nicht mit der Datei vergleichen und meldet nichts.
    if (name === "losetup") return knoten.has(LOOP) ? `7:${LOOP}\n` : "";
    if (name === "dmsetup" && args[0] === "deps") return abhaengigkeiten;
    if (["cryptsetup", "mkfs.ext4", "mount", "resize2fs"].includes(name)) return "";
    throw new Error(`Unerwarteter Aufruf von ${name}`);
  },
}));

beforeEach(() => {
  knoten.clear();
  schliessen.mockClear();
  aufrufe.length = 0;
  scheitert = undefined;
  istLuks = true;
});

describe("Wiederanlauf mit verschlüsseltem Volume", () => {
  beforeEach(() => {
    volumeMitSchluesselplaetzen(32);
    info = { status: 0 };
    abhaengigkeiten = `1 dependencies\t: (7, ${LOOP})\n`;
  });

  it.each([{ status: null, error: new Error("ENOENT") }, { status: null }])("bricht ab, wenn dmsetup fehlt oder abbricht (%j)", (ergebnis) => {
    info = ergebnis;
    expect(() => pruefeVolume(base)).toThrow("Gerätezuordnung");
    expect(schliessen).not.toHaveBeenCalled();
  });

  it("lässt ein Volume ohne offene Zuordnung zum Entsperren zu", () => {
    info = { status: 1 };
    expect(pruefeVolume(base).neu).toBe(false);
    expect(schliessen).not.toHaveBeenCalled();
  });

  it("schließt nach einem Abbruch beim ersten Einrichten die Zuordnung und nennt die fehlenden Schlüsselplätze", () => {
    rmSync(join(base, ".haben-luks", "plaetze"));
    expect(() => pruefeVolume(base)).toThrow("Schlüsselplätze fehlen");
    expect(schliessen).toHaveBeenCalledExactlyOnceWith(`haben-${uuid}`);
  });

  it.each(["\t", " "])("schließt die Zuordnung zum eigenen Loop-Gerät mit Trennzeichen %j", (trenner) => {
    abhaengigkeiten = `1 dependencies${trenner}: (7, ${LOOP})\n`;
    expect(pruefeVolume(base).neu).toBe(false);
    expect(schliessen).toHaveBeenCalledExactlyOnceWith(`haben-${uuid}`);
  });

  it.each([`1 dependencies\t: (7, ${LOOP + 1})`, `1 dependencies\t: (8, ${LOOP})`, `2 dependencies\t: (7, ${LOOP}) (7, ${LOOP + 1})`, ""])(
    "schließt keine fremde oder unklare Zuordnung (%j)",
    (ausgabe) => {
      abhaengigkeiten = ausgabe;
      expect(() => pruefeVolume(base)).toThrow("Zuordnung prüfen");
      expect(schliessen).not.toHaveBeenCalled();
    },
  );
});

describe("erstes Einrichten", () => {
  const key = Buffer.alloc(32, 1);
  const slots = Buffer.alloc(92, 2);
  beforeEach(() => {
    info = { status: 1 };
  });

  it("schreibt die Schlüsselplätze erst, wenn das Dateisystem angelegt ist", () => {
    const volume = pruefeVolume(base);
    scheitert = "mkfs.ext4";
    expect(() => oeffnen(volume, key, slots)).toThrow();
    expect(aufrufe.some((aufruf) => aufruf.startsWith("mkfs.ext4"))).toBe(true);
    expect(existsSync(volume.plaetze)).toBe(false);
  });

  it.each(["cryptsetup luksFormat", "losetup --find", "cryptsetup open", "mkfs.ext4", "mount", "cryptsetup close --deferred"])(
    "hinterlässt nach einem Fehler in %s ein leeres Volume",
    (befehl) => {
      scheitert = befehl;
      expect(() => oeffnen(pruefeVolume(base), key, slots)).toThrow();
      expect(readdirSync(base)).toEqual([]);
      scheitert = undefined;
      expect(oeffnen(pruefeVolume(base), key, slots)).toBe(true);
      expect(pruefeVolume(base).neu).toBe(false);
    },
  );

  it("löscht kein Volume, das seit der Prüfung eingerichtet wurde", () => {
    const volume = pruefeVolume(base);
    volumeMitSchluesselplaetzen(32);
    expect(() => oeffnen(volume, key, slots)).toThrow("EEXIST");
    expect(readdirSync(join(base, ".haben-luks")).sort()).toEqual(["daten", "plaetze", "postgres.luks"]);
  });

  it("nennt die fehlenden Schlüsselplätze nach einem Abbruch vor luksFormat", () => {
    volumeMitSchluesselplaetzen(32);
    rmSync(join(base, ".haben-luks", "plaetze"));
    istLuks = false;
    scheitert = "cryptsetup luksUUID";
    expect(() => pruefeVolume(base)).toThrow("Schlüsselplätze fehlen");
  });

  it("gibt das Mapping nach einem Fehler auch frei, wenn es noch in Benutzung ist", () => {
    scheitert = "mkfs.ext4";
    expect(() => oeffnen(pruefeVolume(base), key, slots)).toThrow();
    expect(aufrufe.at(-1)).toBe(`cryptsetup close --deferred haben-${uuid}`);
  });
});

it("legt auch für die benachbarten Loop-Geräte Knoten an, falls ein anderer Prozess das freie belegt oder eines davor frei wird", () => {
  expect(oeffnen(pruefeVolume(base), Buffer.alloc(32), Buffer.alloc(92))).toBe(true);
  expect(knoten.has(LOOP)).toBe(true);
  expect(knoten.has(LOOP + 1)).toBe(true);
  expect(knoten.has(LOOP - 1)).toBe(true);
});
