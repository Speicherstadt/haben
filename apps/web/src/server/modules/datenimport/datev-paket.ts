import { DatevParseError, datevJournal, type DatevRcFall, parseDatevBuchungsstapel } from "@haben/import";
import type { ExternalImport } from "./external-schema.ts";
import { ExternalImportError } from "./external-validation.ts";

/**
 * Paket des JSON-Eingangs aus einem DATEV-Buchungsstapel, auch über mehrere Jahre: je Zeile eine Buchung
 * (`kind: "journal"`). `rc` nennt den Fall von § 13b je Schlüssel (`511=drittland`), je Automatikkonto
 * (`konto:3125=drittland`) oder je Buchung (`2026/840=drittland`).
 * Der Kontenrahmen kommt aus der Kopfzeile, sonst aus `kontenrahmen` (BuchhaltungsButler lässt das Feld leer); das Anwenden
 * prüft ihn gegen die Firmendaten.
 */
export function datevPaket(bytes: Uint8Array, quelle: string, rc: readonly string[] = [], kontenrahmen?: string): ExternalImport {
  const stack = stapelLesen(bytes);
  const rahmen = stack.header.kontenrahmen || kontenrahmen;
  if (rahmen !== "SKR03" && rahmen !== "SKR04") throw new ExternalImportError("Der Stapel nennt keinen Kontenrahmen: --kontenrahmen SKR03 oder SKR04 angeben.");
  const { entries, probleme } = datevJournal(stack, { kontenrahmen: rahmen, rc: rcFaelle(rc) });
  if (probleme.length > 0) throw new ExternalImportError(`Der Stapel lässt sich so nicht buchen:\n${probleme.join("\n")}`);
  return { version: 2, source: quelle, kontenrahmen: rahmen, entries };
}

function stapelLesen(bytes: Uint8Array) {
  try {
    return parseDatevBuchungsstapel(bytes, { mehrereJahre: true });
  } catch (error) {
    if (error instanceof DatevParseError) throw new ExternalImportError(error.message);
    throw error;
  }
}

function rcFaelle(angaben: readonly string[]) {
  const schluessel: Record<string, DatevRcFall> = {};
  const buchungen: Record<string, DatevRcFall> = {};
  const konten: Record<string, DatevRcFall> = {};
  for (const angabe of angaben.flatMap((a) => a.split(","))) {
    const [ziel, fall] = angabe.trim().split("=");
    if (!ziel || (fall !== "eu" && fall !== "drittland"))
      throw new ExternalImportError(`--rc „${angabe}“: erwartet Schlüssel, konto:Konto oder Jahr/Buchung, dann =eu oder =drittland.`);
    if (ziel.startsWith("konto:")) konten[ziel.slice(6)] = fall;
    else if (ziel.includes("/")) buchungen[ziel] = fall;
    else schluessel[ziel.replace(/^0+/, "")] = fall;
  }
  return { schluessel, buchungen, konten };
}
