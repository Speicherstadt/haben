import { createPdfReader, type PdfReader } from "@speicherstadt/pdf";
import { eq } from "drizzle-orm";
import { SEITEN_HOECHSTENS, type SeitenAngaben } from "../../../lib/belegseiten.ts";
import { db, schema } from "../../db/index.ts";
import { env } from "../../env.ts";
import { loadFile } from "../../storage.ts";
import { type Belegseiten, belegseiten, type Seitenbild, type Seitentext } from "./belegseiten-merker.ts";

export type { Seitentext } from "./belegseiten-merker.ts";

/* Die Seiten eines Belegs aus der Ablage (#2155): Beleg → Prüfsumme → belegseiten-merker.ts. Die Rechte prüft, wer hier aufruft */

/** Mehr Wörter hat keine Belegseite; darüber fehlt der Rest in der Textebene */
const WOERTER_HOECHSTENS = 5000;

/**
 * Prozessweit statt je Modul: Im Build bringen Nitro-Plugins und SSR-Bundle je eine eigene Kopie dieser Datei mit (wie
 * db/index.ts). schliesseBelegseiten() muss den Leser aus jeder Kopie erreichen.
 */
const LESER = Symbol.for("haben.pdfLeser");
const prozessweit = globalThis as { [LESER]?: Set<PdfReader> };

const leser = prozessweit[LESER] ?? new Set();
prozessweit[LESER] = leser;

let geteilt: Belegseiten | undefined;

/** Ein Leser für den ganzen Server. Der gebaute Server nennt den Einstieg des Prozesses in PDF_WORKER_PATH (pdf-worker.ts), im Entwicklungsserver startet der Baustein seinen eigenen */
function seiten(): Belegseiten {
  if (geteilt) return geteilt;
  const einstieg = env().PDF_WORKER_PATH;
  const pdfLeser = createPdfReader({
    maxPages: SEITEN_HOECHSTENS,
    maxWords: WOERTER_HOECHSTENS,
    ...(einstieg ? { workerCommand: [process.execPath, einstieg] } : {}),
  });
  leser.add(pdfLeser);
  geteilt = belegseiten(pdfLeser);
  return geteilt;
}

/**
 * Beendet den Prozess, der PDFs liest, und lehnt ab, was noch wartet, damit der Server sich beenden kann: Jeder
 * laufende und wartende Auftrag hielte ihn sonst am Leben, bis zur Zeitgrenze des Lesers je Auftrag.
 */
export function schliesseBelegseiten(): void {
  for (const offen of leser) offen.close();
}

/** Prüfsumme des Belegs, wenn er ein PDF ist; die Rechte prüft, wer hier aufruft */
async function pdfBeleg(id: string): Promise<string | null> {
  const [doc] = await db
    .select({ sha256: schema.documents.sha256, mimeType: schema.documents.mimeType })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return doc?.mimeType === "application/pdf" ? doc.sha256 : null;
}

/** Null: kein Beleg mit dieser ID oder kein PDF */
export async function belegSeitenAngaben(id: string): Promise<SeitenAngaben | null> {
  const sha256 = await pdfBeleg(id);
  return sha256 ? seiten().angaben(sha256, () => loadFile(sha256)) : null;
}

export async function belegSeitenbild(id: string, seite: number, breite: number): Promise<Seitenbild | null> {
  const sha256 = await pdfBeleg(id);
  return sha256 ? seiten().bild(sha256, () => loadFile(sha256), seite, breite) : null;
}

export async function belegSeitentext(id: string, seite: number): Promise<Seitentext | null> {
  const sha256 = await pdfBeleg(id);
  return sha256 ? seiten().text(sha256, () => loadFile(sha256), seite) : null;
}
