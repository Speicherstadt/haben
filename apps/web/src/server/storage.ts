import { dateispeicher } from "@speicherstadt/gobd-kern/dateispeicher";
import { env } from "./env.ts";

export { sha256Of } from "@speicherstadt/gobd-kern/dateispeicher";
export { type DocumentKind, sniff } from "@speicherstadt/gobd-kern/dateityp";

/** Belegdateien liegen unveränderlich unter ihrem SHA-256: <DOCUMENTS_DIR>/ab/abcdef… */
const speicher = dateispeicher({ verzeichnis: () => env().DOCUMENTS_DIR, bezeichnung: "Belegdatei" });

export const storeFile = speicher.speichern;
export const loadFile = speicher.laden;
export const removeFile = speicher.entfernen;
export const checkFiles = speicher.pruefenAlle;

/** Beim Hochladen vergeht zwischen Speichern und Verknüpfen Zeit. Frühestens nach 24 Stunden gilt eine Datei als verwaist. */
const GRACE_PERIOD = 24 * 60 * 60 * 1000;

/** Auf temporäre Dateien verweist nie ein Datensatz, auch wenn der Hash im Namen zu einem Beleg gehört. */
export async function* orphanFiles(used: Pick<ReadonlySet<string>, "has">, now: Date) {
  const before = now.getTime() - GRACE_PERIOD;
  for await (const entry of speicher.auflisten()) {
    if (entry.geaendert.getTime() < before && (entry.art === "rest" || !used.has(entry.sha256))) yield entry;
  }
}
