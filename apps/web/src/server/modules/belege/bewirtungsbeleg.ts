import { bewirtungsbetraege, bewirtungsstand, hatBewirtung } from "@haben/core";
import { type Bewirtungsbeleg, buildBewirtungsbelegPdf, companyFilename, createRenderClient, type Rechnungsbilder } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { hospitalityVersions } from "./bewirtung.ts";
import { pdfToPageImages } from "./pdf-pages.ts";
import { loadPositionen } from "./positionen.ts";

/*
 * Bewirtungsbeleg (#4055): die Angaben zur Bewirtung mit der Rechnung in einem PDF, zum Ausdrucken und im Jahresarchiv. Er
 * entsteht bei jedem Abruf aus den gespeicherten Fassungen; gebucht und versiegelt bleibt der Beleg mit seiner Datei.
 */

/** Eine Rechnung vom Restaurant hat ein, zwei Seiten; ein langes PDF bleibt als Datei in Haben */
const MAX_SEITEN = 10;
/** Längere Seite in Pixeln: A4 mit rund 170 dpi, auch gedruckt lesbar */
const SEITE_PIXEL = 2000;
const BILDER: Partial<Record<string, "png" | "jpg" | "webp">> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

const NICHT_ABGEBILDET = "Die Rechnung lässt sich hier nicht abbilden. Bewahr ihre Datei zusammen mit diesem Blatt auf.";
const HINWEISE: Partial<Record<string, string>> = {
  "application/xml": "Die Rechnung ist eine E-Rechnung (XML) und hier nicht abgebildet. Bewahr ihre Datei zusammen mit diesem Blatt auf.",
  "image/heic": "Das Foto der Rechnung ist im Format HEIC und hier nicht abgebildet. Bewahr seine Datei zusammen mit diesem Blatt auf.",
};

// Eigener Render-Prozess: Fotos und Seitenbilder brauchen länger als die Vorschau der Editoren und hielten sie auf
const renderer = createRenderClient({ timeoutMs: 30_000 });

/** Seiten der Rechnung als Bilder; was nicht abzubilden ist, sagt der Hinweis */
export async function rechnungsbilder(bytes: Uint8Array, mimeType: string): Promise<Rechnungsbilder> {
  const format = BILDER[mimeType];
  if (format) return { bilder: [{ bytes, format }], hinweis: null };
  if (mimeType !== "application/pdf") return { bilder: [], hinweis: HINWEISE[mimeType] ?? NICHT_ABGEBILDET };
  try {
    const { pages, truncated } = await pdfToPageImages(bytes, MAX_SEITEN, SEITE_PIXEL);
    const bilder = pages.map((seite) => ({ bytes: seite, format: "png" as const }));
    return { bilder, hinweis: truncated ? `Abgebildet sind die ersten ${MAX_SEITEN} Seiten der Rechnung.` : null };
  } catch {
    return { bilder: [], hinweis: NICHT_ABGEBILDET };
  }
}

async function ladeRechnungsbilder(sha256: string, mimeType: string): Promise<Rechnungsbilder> {
  try {
    return await rechnungsbilder(await loadFile(sha256), mimeType);
  } catch {
    return { bilder: [], hinweis: NICHT_ABGEBILDET };
  }
}

/** Bewirtungsbeleg eines Belegs; null ohne Angaben oder ohne Position der Bewirtung */
export async function hospitalityVoucherFile(documentId: string): Promise<{ pdf: Uint8Array; filename: string } | null> {
  const c = schema.documentCancellations;
  const [zeile] = await db
    .select({ doc: schema.documents, storniert: c.createdAt })
    .from(schema.documents)
    .leftJoin(c, eq(c.documentId, schema.documents.id))
    .where(eq(schema.documents.id, documentId));
  const [fassungen, positionen] = await Promise.all([hospitalityVersions(documentId), loadPositionen(documentId)]);
  const [jetzt] = fassungen;
  if (!zeile || !jetzt || !hatBewirtung(positionen)) return null;

  const { doc, storniert } = zeile;
  const firma = await loadCompany();
  const betraege = bewirtungsbetraege(positionen, doc.currency);
  const beleg: Bewirtungsbeleg = {
    firma,
    rechnung: { aussteller: doc.supplierName, nummer: doc.invoiceNumber, datum: doc.documentDate, datei: doc.filename, sha256: doc.sha256 },
    angaben: jetzt,
    betraege,
    stand: bewirtungsstand(fassungen, betraege),
    fassungen: fassungen.map(({ createdAt, createdByName, confirmed }) => ({ createdAt, person: createdByName, confirmed })),
    gebucht: doc.lockedAt,
    storniert,
  };
  const bilder = await ladeRechnungsbilder(doc.sha256, doc.mimeType);
  // Ein Bild, das Typst nicht lesen kann, soll die Angaben nicht verhindern
  const pdf = await buildBewirtungsbelegPdf(renderer, beleg, bilder).catch((error: unknown) => {
    if (bilder.bilder.length === 0) throw error;
    return buildBewirtungsbelegPdf(renderer, beleg, { bilder: [], hinweis: NICHT_ABGEBILDET });
  });
  const stem = ["Bewirtungsbeleg", jetzt.day ?? doc.documentDate, doc.supplierName].filter(Boolean).join("-");
  return { pdf, filename: companyFilename(stem, firma.name, "pdf") };
}
