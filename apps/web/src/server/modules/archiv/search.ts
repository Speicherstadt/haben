import { parseDateSearch, parseEuroSearchRange } from "@haben/core";
import { type AnyColumn, and, desc, eq, or, type SQL, sql } from "drizzle-orm";
import { gueltigeFassung } from "../auswertungen/index.ts";
import { amountIn, amountInEitherSign, inEinerVon, likePattern, unaccentIlike } from "../../../lib/search.ts";
import { type Fundstelle, fundstelleText } from "../../../lib/volltext.ts";
import { db, schema } from "../../db/index.ts";
import { runSearchParts, searchPart } from "../../db/search-parts.ts";
import { fundstelleFeld, textebeneAnfrage, textebeneFund, textebeneTrifft, volltextMuster } from "../../db/volltext.ts";

export interface ArchiveHit {
  id: string;
  target: "auftrag" | "beleg";
  number: string;
  contactName: string;
  date: string;
  gross: number | null;
  source: string;
  /** Wo der Treffer passt, wenn nur über den Text seines PDFs, etwa „PDF: … Wartung Objekt Nord“ */
  fundstelle: string | null;
}

/** Die Einstellung `archiveSearch` (Vorgabe an) als Bedingung, damit sie keine eigene Abfrage braucht */
const archiveSearchEnabled = sql`coalesce((select c.archive_search from company c limit 1), true)`;

const texte = schema.fileTexts;
const belegDateien = schema.lexofficeVoucherFiles;
const auftragsDateien = schema.legacyOrderFiles;

/**
 * Textebene der PDFs im Umzugsarchiv (#2160): je Archivbeleg bzw. Auftragsdokument die Ids, deren PDF passt, und die
 * Fundstelle im ersten passenden PDF. Über den `tsvector`-Index von `file_texts` (docs/adr/suche-pdf-text.md).
 */
const PDF_QUELLEN = {
  beleg: { dateien: belegDateien, spalte: texte.lexofficeVoucherFileId, besitzer: belegDateien.voucherId },
  auftrag: { dateien: auftragsDateien, spalte: texte.legacyOrderFileId, besitzer: auftragsDateien.orderId },
} as const;

/** Ids der Archivbelege bzw. Auftragsdokumente, deren PDF zur Eingabe aus `textebeneAnfrage` passt */
export function archivPdfIds(ziel: keyof typeof PDF_QUELLEN, anfrage: string) {
  const { dateien, spalte, besitzer } = PDF_QUELLEN[ziel];
  return db.select({ id: besitzer }).from(texte).innerJoin(dateien, eq(dateien.id, spalte)).where(textebeneTrifft(texte.text, anfrage));
}

function archivPdfFund(ziel: keyof typeof PDF_QUELLEN, id: AnyColumn, query: string, anfrage: string) {
  const { dateien, spalte, besitzer } = PDF_QUELLEN[ziel];
  return sql<Fundstelle | null>`(${db
    .select({ fund: textebeneFund(texte.text, query) })
    .from(texte)
    .innerJoin(dateien, eq(dateien.id, spalte))
    .where(and(eq(besitzer, id), textebeneTrifft(texte.text, anfrage)))
    .orderBy(dateien.createdAt, dateien.id)
    .limit(1)})`;
}

const archiveFields = (t: typeof schema.lexofficeVouchers | typeof schema.legacyOrderDocuments) => ({
  id: t.id,
  number: t.number,
  contactName: t.contactName,
  date: t.date,
  gross: t.gross,
  source: t.source,
});

/**
 * Bedingung eines Teils: die kurzen Felder und ab drei Zeichen Text der PDFs; die PDFs als `id in (… union …)`, nicht im
 * `OR`, damit die Trigramm-Indizes greifen (docs/architektur-suche.md, „Schnellsuche“)
 */
function archivTreffer(
  ziel: keyof typeof PDF_QUELLEN,
  t: typeof schema.lexofficeVouchers | typeof schema.legacyOrderDocuments,
  kurz: SQL | undefined,
  anfrage: string | null,
) {
  if (anfrage === null) return kurz;
  return inEinerVon(t.id, [db.select({ id: t.id }).from(t).where(kurz), archivPdfIds(ziel, anfrage)]);
}

/**
 * Teile der gemeinsamen Abfrage des Archivs aus dem Umzug (#617): Aufträge und Belege aus Lexoffice/sevDesk/
 * BuchhaltungsButler, ab drei Zeichen Text auch nach dem Text ihrer PDFs (#2160). Nur aktiv, wenn die Einstellung
 * `archiveSearch` eingeschaltet ist (Vorgabe an). Eigene Funktion, damit ein Test ihren Plan prüft.
 */
export function archivSearchParts(query: string, limit = 5) {
  const pattern = likePattern(query);
  const range = parseEuroSearchRange(query);
  const queryDate = parseDateSearch(query);
  const muster = volltextMuster(query);
  const anfrage = textebeneAnfrage(query);

  const lv = schema.lexofficeVouchers;
  const lo = schema.legacyOrderDocuments;
  const kurzBeleg = or(
    unaccentIlike(lv.number, pattern),
    unaccentIlike(lv.contactName, pattern),
    unaccentIlike(lv.remark, pattern),
    ...(range !== null ? [amountInEitherSign(lv.gross, range)] : []),
    ...(queryDate !== null ? [eq(lv.date, queryDate)] : []),
  );
  const kurzAuftrag = or(
    unaccentIlike(lo.number, pattern),
    unaccentIlike(lo.contactName, pattern),
    ...(range !== null ? [amountIn(lo.gross, range)] : []),
    ...(queryDate !== null ? [eq(lo.date, queryDate)] : []),
  );
  const fund = (ziel: keyof typeof PDF_QUELLEN, id: AnyColumn, kurz: SQL | undefined) =>
    fundstelleFeld(kurz, anfrage === null ? null : muster, () => archivPdfFund(ziel, id, query, anfrage ?? ""));
  const mitFundstelle = <T extends { fundstelle: Fundstelle | null }>(row: T) => ({
    ...row,
    fundstelle: row.fundstelle ? fundstelleText(row.fundstelle, query) : null,
  });

  return {
    vouchers: searchPart(
      { ...archiveFields(lv), fundstelle: fund("beleg", lv.id, kurzBeleg) },
      (fields) =>
        db
          .select(fields)
          .from(lv)
          .where(and(archiveSearchEnabled, gueltigeFassung("lexoffice_vouchers"), archivTreffer("beleg", lv, kurzBeleg, anfrage)))
          .orderBy(desc(lv.date))
          .limit(limit + 1),
      (rows) => rows.map((v) => ({ ...mitFundstelle(v), target: "beleg" as const })),
    ),
    orders: searchPart(
      { ...archiveFields(lo), fundstelle: fund("auftrag", lo.id, kurzAuftrag) },
      (fields) =>
        db
          .select(fields)
          .from(lo)
          .where(and(archiveSearchEnabled, archivTreffer("auftrag", lo, kurzAuftrag, anfrage)))
          .orderBy(desc(lo.date))
          .limit(limit + 1),
      (rows) => rows.map((o) => ({ ...mitFundstelle(o), target: "auftrag" as const })),
    ),
  };
}

/** Archiv aus dem Umzug für die Befehlspalette: beide Teile in einer Abfrage, die neuesten zuerst */
export async function searchArchive(query: string, limit = 5): Promise<{ hits: ArchiveHit[]; more: boolean }> {
  const { vouchers, orders } = await runSearchParts(archivSearchParts(query, limit));
  const merged: ArchiveHit[] = [...vouchers, ...orders].sort((a, b) => b.date.localeCompare(a.date));
  return { hits: merged.slice(0, limit), more: merged.length > limit };
}
