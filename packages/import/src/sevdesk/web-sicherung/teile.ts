import { zipSync } from "fflate";
import { SEV_WEB_FORMAT, SEV_WEB_VERSION, type SevWebAntwort, type SevWebEintrag, type SevWebManifest } from "./format.ts";

/* ZIP-Teile der Sicherung aus der Web-Oberfläche (#3629): einteilen nach Größe und je Teil bauen, ohne Kompression */

/** Größe eines Teils, wie bei Lexware: Haben nimmt bis 100 MB je Datei an */
export const SEV_WEB_TEIL_GRENZE = 50 * 1024 * 1024;

/** Teilt Schlüssel mit ihrer Größe der Reihe nach in Teile bis `grenze`; eine größere Antwort bekommt einen Teil für sich */
export function teileEinteilen(groessen: Iterable<[string, number]>, grenze = SEV_WEB_TEIL_GRENZE): string[][] {
  const teile: { schluessel: string[]; summe: number }[] = [];
  for (const [schluessel, groesse] of groessen) {
    const letzter = teile.at(-1);
    if (letzter && (letzter.schluessel.length === 0 || letzter.summe + groesse <= grenze)) {
      letzter.schluessel.push(schluessel);
      letzter.summe += groesse;
    } else teile.push({ schluessel: [schluessel], summe: groesse });
  }
  return teile.length ? teile.map((t) => t.schluessel) : [[]];
}

/** Baut einen Teil: manifest.json, anfragen.json und je Antwort ihren Inhalt */
export function teilBauen(
  kopf: Omit<SevWebManifest, "format" | "version" | "teil" | "teile" | "anfragen">,
  teil: number,
  teile: number,
  antworten: [string, SevWebAntwort][],
): Uint8Array {
  const encoder = new TextEncoder();
  const dateien: Record<string, Uint8Array> = {};
  const eintraege: SevWebEintrag[] = antworten.map(([schluessel, a], n) => {
    const datei = `antworten/${n + 1}`;
    dateien[datei] = a.body;
    return { schluessel, status: a.status, contentType: a.contentType, contentDisposition: a.contentDisposition, datei };
  });
  const manifest: SevWebManifest = { format: SEV_WEB_FORMAT, version: SEV_WEB_VERSION, ...kopf, teil, teile, anfragen: eintraege.length };
  dateien["manifest.json"] = encoder.encode(JSON.stringify(manifest, null, 2));
  dateien["anfragen.json"] = encoder.encode(JSON.stringify(eintraege));
  return zipSync(dateien, { level: 0 });
}
