import type { Letterhead } from "@haben/dokumente";
import { unterlegeBriefpapierBegrenzt } from "./briefpapier-pdf-prozess.ts";

/**
 * Wendet ein PDF-Briefpapier auf jedes Ergebnis des eingebauten oder eigenen Layouts an. Nimmt auch ein Promise: Ein
 * vergessenes await meldet TypeScript hier nicht, und das Briefpapier fehlte ohne Fehler.
 */
export async function mitBriefpapier<T>(ergebnis: T | Promise<T>, letterhead: Letterhead): Promise<T> {
  const result = await ergebnis;
  if (!letterhead.backgroundPdf) return result;
  const pdf = (bytes: Uint8Array) => unterlegeBriefpapierBegrenzt(bytes, letterhead.backgroundPdf!, letterhead.options);
  if (result instanceof Uint8Array) return (await pdf(result)) as T;
  if (result && typeof result === "object" && "pdf" in result && result.pdf instanceof Uint8Array) {
    return { ...result, pdf: await pdf(result.pdf) } as T;
  }
  return result;
}
