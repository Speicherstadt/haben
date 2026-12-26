import { gunzipSync as gunzipNode } from "node:zlib";
import { zipLesen } from "./zip-lesen.ts";

/*
 * Grenze beim Entpacken hochgeladener Archive (Zip-Bombe). Eine kleine ZIP- oder gzip-Datei kann zu Gigabytes
 * anschwellen und den Speicher der App füllen, bevor der Import merkt, dass der Inhalt nicht passt. Auslösen kann das
 * nur, wer angemeldet ist und importieren darf; die Grenze schützt trotzdem vor einer präparierten Datei aus fremder Hand.
 */

export { zipLesen };

/** Das Archiv ist entpackt viel größer als die Datei selbst und wird nicht gelesen */
export class EntpackGrenzeError extends Error {}

/**
 * Wie weit ein Archiv beim Entpacken wachsen darf: das Zwanzigfache der Datei plus 64 MiB, höchstens 2 GiB. Echte
 * Exporte bestehen aus PDF und Bildern (kaum komprimierbar) sowie CSV, JSON und XML (gut komprimierbar) und bleiben weit
 * darunter.
 */
export function maxUnpackedBytes(packedBytes: number): number {
  return Math.min(2 * 1024 ** 3, 64 * 1024 ** 2 + 20 * packedBytes);
}

/**
 * Wie viel noch entpackt werden darf. Äußere und innere Archive (Belege.zip im Export) sowie mehrere Teile eines Uploads
 * teilen sich ein Budget: Sonst bekäme jedes innere Archiv eine eigene Grenze nach seiner entpackten Größe, und eine
 * verschachtelte Bombe wüchse mit jeder Ebene um das Zwanzigfache.
 */
export interface EntpackBudget {
  left: number;
}

/** Budget für einen Upload aus der Größe aller seiner Dateien zusammen */
export function entpackBudget(packedBytes: number): EntpackBudget {
  return { left: maxUnpackedBytes(packedBytes) };
}

/**
 * Entpackt ein ZIP mit Grenze: Gezählt werden vor dem Entpacken die Größen aus dem Inhaltsverzeichnis, und kein Eintrag wird
 * weiter entpackt, als dort steht (zip-lesen.ts). Es zählt das Größere aus entpackter und gepackter Größe: Ein gespeicherter
 * Eintrag (ohne Kompression) hat die gepackte, und mehrere Einträge dürfen auf denselben Datenblock zeigen. Zu groß:
 * EntpackGrenzeError; ein kaputtes ZIP: ein anderer Fehler. `wanted` wählt Einträge nach Namen; die übrigen zählen nicht.
 */
export function unzipBegrenzt(
  bytes: Uint8Array,
  budget: EntpackBudget = entpackBudget(bytes.length),
  wanted: (name: string) => boolean = () => true,
): Record<string, Uint8Array> {
  let tooLarge = false;
  try {
    return zipLesen(bytes, (file) => {
      if (!wanted(file.name)) return false;
      budget.left -= Math.max(file.size, file.originalSize);
      if (budget.left < 0) {
        tooLarge = true;
        throw new Error("zu groß");
      }
      return true;
    });
  } catch (error) {
    if (tooLarge) throw new EntpackGrenzeError("Die Datei ist entpackt viel größer als gepackt und wird nicht gelesen.");
    throw error;
  }
}

/** gunzip mit derselben Grenze; gzip nennt die Größe nicht vorab, zlib bricht deshalb beim Entpacken an der Grenze ab */
export function gunzipBegrenzt(bytes: Uint8Array, budget: EntpackBudget = entpackBudget(bytes.length)): Uint8Array {
  try {
    const out = new Uint8Array(gunzipNode(bytes, { maxOutputLength: Math.max(0, budget.left) }));
    budget.left -= out.length;
    return out;
  } catch (error) {
    if (error instanceof RangeError || (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") {
      throw new EntpackGrenzeError("Die Datei ist entpackt viel größer als gepackt und wird nicht gelesen.");
    }
    throw error;
  }
}
