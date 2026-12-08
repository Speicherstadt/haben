import { isDatevFile, otherDatevExportName } from "@haben/import";
import { type EntpackBudget, EntpackGrenzeError, unzipBegrenzt } from "@haben/import/entpack-grenze";
import { ArchiveError } from "./archive-store.ts";

/*
 * DATEV-Export der Kanzlei als ZIP (#2593): DATEV packt die Stapel eines Jahres, oft in einem Ordner mit dem Namen des
 * Mandanten, in eine ZIP. Haben legt jeden Stapel darin ab, als wäre er einzeln hochgeladen. Erkannt wird die ZIP daran,
 * dass jede Datei darin ein DATEV-Export ist und mindestens eine ein Buchungsstapel; jede andere ZIP, etwa der
 * Gesamtexport aus sevDesk mit Belegbildern, liegt wie bisher unverändert im Archiv.
 */

/** Stapel unter „abweichende Wirtschaftsjahre/“ stammen aus einem sevDesk-Export und gehören in dessen Übernahme (leser.ts) */
const SEVDESK_NEBENSTAPEL = /(^|\/)abweichende Wirtschaftsjahre\//i;

/** Vom Mac beim Packen beigelegt (Ressourcen, Ordneransicht), kein Teil des Exports */
const isMacJunk = (name: string) => name.startsWith("__MACOSX/") || /(^|\/)\._/.test(name) || /(^|\/)\.DS_Store$/.test(name);

/**
 * Die DATEV-Exporte in der ZIP, mit dem Dateinamen ohne Ordner, Buchungsstapel zuerst; null, wenn die Datei keine
 * solche ZIP ist. Zu groß entpackt: ArchiveError.
 */
export function datevZipEntries(bytes: Uint8Array, budget?: EntpackBudget): { filename: string; bytes: Uint8Array; stack: boolean }[] | null {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) return null;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipBegrenzt(bytes, budget);
  } catch (error) {
    if (error instanceof EntpackGrenzeError) throw new ArchiveError(error.message);
    return null;
  }
  const files = Object.entries(entries).filter(([name]) => !name.endsWith("/") && !isMacJunk(name));
  if (files.length === 0 || files.some(([name, content]) => SEVDESK_NEBENSTAPEL.test(name) || !isDatevFile(content))) return null;
  const found = files.map(([name, content]) => ({ filename: name.split("/").pop()!, bytes: content, stack: otherDatevExportName(content) === null }));
  if (!found.some((f) => f.stack)) return null;
  return found.sort((a, b) => Number(b.stack) - Number(a.stack));
}
