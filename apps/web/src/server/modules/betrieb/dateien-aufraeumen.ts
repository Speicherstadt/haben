import { fileInUse, fileReferencesMatchSchema, lockFileCleanup, lockFileUse, referencedHashes } from "../../db/file-in-use.ts";
import { db } from "../../db/index.ts";
import { orphanFiles, removeOrphan, type Speichereintrag } from "../../storage.ts";

/** Das Auflisten ist nur eine Momentaufnahme. Die Sperre gilt vom erneuten Nachsehen bis nach dem Löschen. */
async function loesche(eintrag: Speichereintrag): Promise<boolean> {
  return db.transaction(async (tx) => {
    const hash = eintrag.art === "datei" ? eintrag.sha256 : eintrag.name.slice(0, 64);
    await lockFileUse(tx, hash);
    await lockFileCleanup(tx, "cleanup");
    if (eintrag.art === "datei" && (await fileInUse(tx, hash))) return false;
    return removeOrphan(eintrag);
  });
}

/** Betriebsprotokoll des Befehls, ohne Dateinamen von Belegen oder Angaben aus der Datenbank. */
export async function dateienAufraeumen(loeschen: boolean): Promise<0 | 1> {
  if (!(await fileReferencesMatchSchema(db))) {
    console.error("Die SHA-256-Spalten der Datenbank passen nicht zu den bekannten Dateiverweisen. Nichts gelöscht.");
    return 1;
  }
  const verweise = await referencedHashes(db);
  // let: nur Summen im Speicher halten und jede Löschung sofort ausgeben, auch bei späterem Abbruch
  let anzahl = 0,
    bytes = 0;
  for await (const eintrag of orphanFiles(verweise, new Date())) {
    if (loeschen && !(await loesche(eintrag))) continue;
    const name = eintrag.art === "datei" ? eintrag.sha256 : eintrag.name;
    console.log(`${loeschen ? "Gelöscht" : "Verwaist"}: ${name} (${eintrag.groesse} Byte)`);
    anzahl++;
    bytes += eintrag.groesse;
  }
  console.log(`${loeschen ? "Gelöscht" : "Vorschau"}: ${anzahl} ${anzahl === 1 ? "Datei" : "Dateien"}, ${bytes} Byte`);
  if (!loeschen && anzahl > 0) console.log("Zum Löschen haben dateien-aufraeumen --loeschen aufrufen.");
  return 0;
}
