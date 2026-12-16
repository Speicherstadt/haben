import { and, desc, eq, notExists, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";
import { type PdfVolltext, type PdfZuVolltext, pdfVolltext } from "./pdf-volltext.ts";

/*
 * Textebene der PDFs für die Suche (#2160): Belege beim Hochladen, der Bestand und die Dateien des Umzugsarchivs im
 * Nachlauf des Schedulers, je Lauf ein Stapel, bis alles ausgelesen ist. Ausgelesen wird nur lokal mit MuPDF, nie
 * über einen KI-Dienst.
 */

/** Herkunft in `file_texts.source` */
export const HERKUNFT_TEXTEBENE = "pdf-textebene";
const AKTEUR = "system:textebene";

/** Je Lauf höchstens so viele Dateien und so lange; der nächste Lauf macht weiter */
const JE_LAUF = 500;
const DAUER_MS = 10 * 60 * 1000;

const ft = schema.fileTexts;
const d = schema.documents;
const archivbelegDateien = schema.lexofficeVoucherFiles;
const auftragsDateien = schema.legacyOrderFiles;

/** Woher eine Datei stammt: Beleg, Datei eines Archivbelegs oder eines Auftragsdokuments aus dem Umzug */
export type TextQuelle = "beleg" | "archivbeleg" | "auftrag";

/** Spalte der Quelle in `file_texts`, genau eine ist gesetzt */
const QUELLSPALTE = { beleg: ft.documentId, archivbeleg: ft.lexofficeVoucherFileId, auftrag: ft.legacyOrderFileId } as const satisfies Record<
  TextQuelle,
  unknown
>;
const QUELLWERT: Record<TextQuelle, (id: string) => Partial<typeof ft.$inferInsert>> = {
  beleg: (id) => ({ documentId: id }),
  archivbeleg: (id) => ({ lexofficeVoucherFileId: id }),
  auftrag: (id) => ({ legacyOrderFileId: id }),
};

/**
 * Speichert die Textebene einer Datei. Ein vorhandener Eintrag einer anderen Herkunft weicht nur, wenn die Textebene
 * Text hat: Text aus der Textebene geht vor, ein Scan ohne Text überschreibt nie, was eine andere Herkunft gefunden hat.
 */
export async function textebeneSpeichern(id: string, ergebnis: PdfVolltext, quelle: TextQuelle = "beleg"): Promise<void> {
  try {
    await eintragen(quelle, id, ergebnis);
  } catch (error) {
    // Mehr verschiedene Wörter, als ein tsvector fasst (1 MB): Der Eintrag bleibt ohne Text, sonst hielte die Datei jeden
    // Nachlauf an derselben Stelle an
    if ((error as { cause?: { code?: string } }).cause?.code !== "54000") throw error;
    await eintragen(quelle, id, { text: null, gekuerzt: true });
  }
}

async function eintragen(quelle: TextQuelle, id: string, { text, gekuerzt }: PdfVolltext): Promise<void> {
  await withActor(AKTEUR, (tx) =>
    tx
      .insert(ft)
      .values({ ...QUELLWERT[quelle](id), source: HERKUNFT_TEXTEBENE, text, truncated: gekuerzt })
      .onConflictDoUpdate({
        target: QUELLSPALTE[quelle],
        set: { source: HERKUNFT_TEXTEBENE, text, truncated: gekuerzt, updatedAt: new Date() },
        setWhere: sql`excluded.text is not null and ${ft.source} <> ${HERKUNFT_TEXTEBENE}`,
      }),
  );
}

/** Liest die Textebene einer PDF-Datei aus und meldet, ob sie gespeichert wurde */
export async function textebeneAuslesen(id: string, pdf: Uint8Array, lesen: PdfZuVolltext = pdfVolltext, quelle: TextQuelle = "beleg") {
  const ergebnis = await lesen(pdf);
  if (typeof ergebnis === "string") return ergebnis;
  await textebeneSpeichern(id, ergebnis, quelle);
  return "gespeichert" as const;
}

/** Nach dem Hochladen: Fehler landen im Log und halten den Upload nie auf; der Nachlauf versucht es erneut */
export function textebeneNachUpload(documentId: string, pdf: Uint8Array): Promise<void> {
  return textebeneAuslesen(documentId, pdf).then(
    () => undefined,
    (error: unknown) => console.error("Textebene des Belegs", error),
  );
}

/** PDF-Dateien einer Quelle ohne Eintrag, die neuesten zuerst */
function offene(quelle: TextQuelle, limit: number): Promise<{ id: string; sha256: string }[]> {
  if (quelle === "beleg") {
    return db
      .select({ id: d.id, sha256: d.sha256 })
      .from(d)
      .where(and(eq(d.mimeType, "application/pdf"), notExists(db.select({ id: ft.id }).from(ft).where(eq(ft.documentId, d.id)))))
      .orderBy(desc(d.uploadedAt), d.id)
      .limit(limit);
  }
  // Archivdateien: Original-PDF, Anhänge und Vorlagen; das XML einer E-Rechnung ist kein PDF
  const t = quelle === "archivbeleg" ? archivbelegDateien : auftragsDateien;
  return db
    .select({ id: t.id, sha256: t.sha256 })
    .from(t)
    .where(and(eq(t.mimeType, "application/pdf"), notExists(db.select({ id: ft.id }).from(ft).where(eq(QUELLSPALTE[quelle], t.id)))))
    .orderBy(desc(t.createdAt), t.id)
    .limit(limit);
}

export interface TextebeneLauf {
  ausgelesen: number;
  /** Datei fehlt; das meldet die Vollprüfung der Dateien, sie bleibt für den nächsten Lauf offen */
  ohneDatei: number;
  /** Mindestens eine Datei bleibt nach einem Lesefehler offen */
  lesefehler: boolean;
}

/** Belege zuerst, sie sucht man am häufigsten; danach das Umzugsarchiv */
const REIHENFOLGE: readonly TextQuelle[] = ["beleg", "archivbeleg", "auftrag"];

/**
 * Nachlauf für den Bestand: höchstens `JE_LAUF` Dateien oder `DAUER_MS`, danach im nächsten Lauf weiter. Wiederholbar:
 * Eine Datei mit Eintrag, auch einem ohne Text, kommt nicht wieder dran. Fehlt eine Datei, bleibt sie offen.
 */
export async function runDueTextebene(lesen: PdfZuVolltext = pdfVolltext, grenzen = { jeLauf: JE_LAUF, dauerMs: DAUER_MS }): Promise<TextebeneLauf> {
  const ende = Date.now() + grenzen.dauerMs;
  const lauf: TextebeneLauf = { ausgelesen: 0, ohneDatei: 0, lesefehler: false };
  // let: Auch fehlende Dateien und abgebrochene Leseversuche zählen zum Stapel.
  let rest = grenzen.jeLauf;
  for (const quelle of REIHENFOLGE) {
    if (rest <= 0 || Date.now() > ende) break;
    // Einmal die Liste holen: Eine Datei, die im Speicher fehlt, bleibt offen und käme sonst in derselben Runde wieder
    for (const { id, sha256 } of await offene(quelle, rest)) {
      if (Date.now() > ende) return lauf;
      rest--;
      let pdf: Uint8Array;
      try {
        pdf = await loadFile(sha256);
      } catch {
        lauf.ohneDatei++;
        continue;
      }
      const status = await textebeneAuslesen(id, pdf, lesen, quelle);
      if (status === "gespeichert") lauf.ausgelesen++;
      else lauf.lesefehler = true;
      if (status === "leser-nicht-verfuegbar") return lauf;
    }
  }
  return lauf;
}
