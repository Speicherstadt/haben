import { strToU8, type UnzipFileInfo, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { unzipBegrenzt } from "./entpack-grenze.ts";
import { unzipLimited } from "./sevdesk/export/entpacken.ts";
import { zipLesen } from "./zip-lesen.ts";

/** ZIP mit einem Eintrag, dessen entpackte Größe im Inhaltsverzeichnis `angabe` lautet statt der wahren */
function mitAngabe(name: string, inhalt: Uint8Array, angabe: number): Uint8Array {
  const zip = zipSync({ [name]: inhalt }, { level: 9 });
  const view = new DataView(zip.buffer);
  const verzeichnis = view.getUint32(zip.length - 6, true);
  view.setUint32(verzeichnis + 24, angabe, true);
  return zip;
}

const dauer = (work: () => unknown) => {
  const start = performance.now();
  work();
  return performance.now() - start;
};

describe("zipLesen", () => {
  it("liest wie fflate: gepackt, ungepackt, leer, Ordner, Umlaute und Kommentar am Ende", () => {
    const zip = zipSync({
      "a.txt": strToU8("Hallo ".repeat(1_000)),
      "ordner/büro.txt": [strToU8("ungepackt"), { level: 0 }],
      "leer.txt": new Uint8Array(),
      "ordner/": new Uint8Array(),
    });
    const kommentar = strToU8("Kommentar");
    const mitKommentar = new Uint8Array([...zip, ...kommentar]);
    new DataView(mitKommentar.buffer).setUint16(zip.length - 2, kommentar.length, true);
    for (const datei of [zip, mitKommentar]) {
      const gesehen: UnzipFileInfo[] = [];
      const erwartet: UnzipFileInfo[] = [];
      expect(zipLesen(datei, (file) => gesehen.push(file) > 0)).toEqual(unzipSync(datei, { filter: (file) => erwartet.push(file) > 0 }));
      expect(gesehen).toEqual(erwartet);
    }
    expect(Object.keys(zipLesen(zip, (file) => file.name === "a.txt"))).toEqual(["a.txt"]);
  });

  it("liest Größen aus dem Zusatzfeld ZIP64", () => {
    const inhalt = strToU8("Inhalt ".repeat(50));
    const zip = zipSync({ "a.txt": [inhalt, { extra: { 1: new Uint8Array(16) } }] });
    const view = new DataView(zip.buffer);
    const verzeichnis = view.getUint32(zip.length - 6, true);
    const zusatz = verzeichnis + 46 + view.getUint16(verzeichnis + 28, true);
    const [gepackt, entpackt] = [view.getUint32(verzeichnis + 20, true), view.getUint32(verzeichnis + 24, true)];
    view.setUint32(zusatz + 4, entpackt, true);
    view.setUint32(zusatz + 12, gepackt, true);
    view.setUint32(verzeichnis + 20, 0xffffffff, true);
    view.setUint32(verzeichnis + 24, 0xffffffff, true);
    expect(zipLesen(zip, () => true)["a.txt"]).toEqual(inhalt);
  });

  it("wirft bei einer Datei, die kein ZIP oder abgeschnitten ist", () => {
    expect(() => zipLesen(strToU8("kein zip"), () => true)).toThrow();
    expect(() => zipLesen(new Uint8Array(), () => true)).toThrow();
    const zip = zipSync({ "a.txt": strToU8("x".repeat(500)) });
    expect(() => zipLesen(zip.slice(0, -10), () => true)).toThrow();
  });

  it("wirft, wenn das Ende mehr Einträge nennt, als im Verzeichnis stehen", () => {
    const zip = zipSync({ "a.txt": strToU8("a") });
    const view = new DataView(zip.buffer);
    view.setUint16(zip.length - 14, 2, true);
    expect(() => zipLesen(zip, () => true)).toThrow("Verzeichnis");
    // ZIP64 (APPNOTE 4.3.14, 4.3.15): Ende mit 2^40 Einträgen und Verweis darauf, ohne einen einzigen Eintrag davor
    const zip64 = new Uint8Array(56 + 20 + 22);
    const ende = new DataView(zip64.buffer);
    ende.setUint32(0, 0x06064b50, true);
    ende.setUint32(36, 2 ** 8, true);
    ende.setUint32(56, 0x07064b50, true);
    ende.setUint32(76, 0x06054b50, true);
    let gesehen = 0;
    const filter = () => {
      if (++gesehen > 1_000) throw new Error("läuft weiter");
      return false;
    };
    expect(() => zipLesen(zip64, filter)).toThrow("Verzeichnis");
    expect(gesehen).toBeLessThanOrEqual(1);
  });

  it("wirft bei einem ungepackten Eintrag, dessen zwei Größen nicht übereinstimmen", () => {
    const zip = zipSync({ "a.txt": [strToU8("ungepackt"), { level: 0 }] });
    const view = new DataView(zip.buffer);
    view.setUint32(view.getUint32(zip.length - 6, true) + 24, 1, true);
    expect(() => zipLesen(zip, () => true)).toThrow("Größe");
  });

  it("bricht ab, sobald ein Eintrag mehr enthält, als das Verzeichnis sagt", () => {
    const zip = mitAngabe("a.bin", new Uint8Array(200 * 1024 * 1024), 10);
    const ms = dauer(() => {
      expect(() => unzipBegrenzt(zip)).toThrow();
      expect(unzipLimited(zip, { limits: { maxEntries: 10, maxUnpackedBytes: 1024 }, entries: 0, bytes: 0 }, () => true)).toMatchObject({ ok: false });
    });
    expect(ms).toBeLessThan(500);
    expect(() => zipLesen(mitAngabe("b.txt", strToU8("ab"), 0), () => true)).toThrow();
  }, 60_000);
});
