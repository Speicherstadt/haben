import {
  LEX_ORDER_DOCUMENT_TYPES,
  LexofficeApiError,
  lexDate,
  lexOrderExternalId,
  mapOrderDocument,
  type LexOrderDocumentType,
  type LexofficeSource,
} from "@haben/import";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { attachOrderFiles, isPdfFile, storeLegacyOrder, type LegacyOriginalFile } from "./legacy-store.ts";
import { LexofficeError, progressMessage } from "./umzug-gemeinsam.ts";
import type { Save } from "./umzug-lauf.ts";

/*
 * Angebote, Auftragsbestätigungen und Lieferscheine aus Lexware Office als Auftragsdokumente im Archiv
 * (legacy_order_documents, source lexoffice), wie die aus sevDesk und FastBill (#1911): ohne Buchung und ohne Einfluss
 * auf den Abgleich. Entwürfe bleiben draußen. Ein neuer Lauf überspringt schon archivierte an ihrer Kennung
 * lexoffice/<Art>/<ID> und holt nur ein fehlendes PDF nach.
 */

type Item = { id: string; type: LexOrderDocumentType; number: string };
type Outcome = "imported" | "withoutPdf" | "known" | "pdfNachgeholt";

const isOrderType = (type: string): type is LexOrderDocumentType => (LEX_ORDER_DOCUMENT_TYPES as readonly string[]).includes(type);

/** Abgebrochen oder Schlüssel ungültig: Der Lauf endet. Der Client meldet einen Abbruch als eigenen Fehler, nicht als AbortError. */
const endsRun = (error: unknown, signal: AbortSignal) =>
  signal.aborted || (error instanceof Error && error.name === "AbortError") || (error instanceof LexofficeApiError && error.status === 401);

/**
 * 403 betrifft eine Art von Auftragsdokumenten, nicht den Lauf: Ein Schlüssel aus der Zeit vor dem Angebots-Endpunkt darf
 * Angebote nicht lesen (developers.lexware.io, Quotations Endpoint), die übrigen Arten, Belege und Rechnungen aber schon.
 */
const forbidden = (error: unknown) => error instanceof LexofficeApiError && error.status === 403;
const TYPE_LABELS: Record<LexOrderDocumentType, string> = {
  quotation: "Angebote",
  orderconfirmation: "Auftragsbestätigungen",
  deliverynote: "Lieferscheine",
};
const noAccess = (what: string) => `Der API-Schlüssel darf ${what} nicht lesen. Lege in Lexware Office einen neuen Schlüssel an und starte den Abruf erneut.`;

export async function importLexofficeOrders(
  actor: string,
  importId: string,
  client: LexofficeSource,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
  save: Save,
): Promise<void> {
  const result = { imported: 0, known: 0, withoutPdf: 0, pdfNachgeholt: 0 };
  progress.lexofficeOrders = result;
  // Arten, die der Schlüssel nicht lesen darf: ein offener Punkt je Art, danach keine Anfrage mehr für sie
  const blocked = new Set<LexOrderDocumentType>();
  try {
    for await (const listed of client.voucherList([...LEX_ORDER_DOCUMENT_TYPES])) {
      signal.throwIfAborted();
      if (!isOrderType(listed.voucherType)) continue;
      if (listed.voucherStatus === "draft") {
        progress.ignored = { drafts: (progress.ignored?.drafts ?? 0) + 1 };
        continue;
      }
      if (blocked.has(listed.voucherType)) continue;
      const item: Item = { id: listed.id, type: listed.voucherType, number: listed.voucherNumber ?? "" };
      try {
        const outcome = await importOrder(actor, importId, client, item);
        if (outcome === "known" || outcome === "pdfNachgeholt") result.known += 1;
        else result.imported += 1;
        if (outcome === "withoutPdf") result.withoutPdf += 1;
        if (outcome === "pdfNachgeholt") result.pdfNachgeholt += 1;
      } catch (error) {
        if (endsRun(error, signal)) throw error;
        progress.failed.push(forbidden(error) ? blockedType(blocked, item.type) : notImported(item, error));
      }
      await save();
    }
  } catch (error) {
    if (endsRun(error, signal)) throw error;
    progress.failed.push({
      lexofficeId: "lexoffice/auftragsdokumente",
      number: "Auftragsdokumente",
      message: forbidden(error) ? noAccess("Angebote, Auftragsbestätigungen und Lieferscheine") : progressMessage(error),
    });
  }
  await save(true);
}

type Failed = LexofficeImportProgress["failed"][number];

const notImported = (item: Item, error: unknown): Failed => ({
  lexofficeId: lexOrderExternalId(item.type, item.id),
  number: item.number,
  message: `Auftragsdokument nicht übernommen: ${progressMessage(error)}`,
});

/** Merkt die Art als gesperrt und nennt sie als einen offenen Punkt */
function blockedType(blocked: Set<LexOrderDocumentType>, type: LexOrderDocumentType): Failed {
  blocked.add(type);
  return { lexofficeId: `lexoffice/${type}`, number: TYPE_LABELS[type], message: noAccess(TYPE_LABELS[type]) };
}

async function pdfOf(client: LexofficeSource, item: Item, number: string): Promise<LegacyOriginalFile[]> {
  const download = await client.orderDocumentPdf(item.type, item.id);
  if (!download || !isPdfFile(download.bytes)) return [];
  return [{ role: "pdf", sourceFileId: null, filename: download.filename ?? `${number || item.id}.pdf`, mimeType: "application/pdf", bytes: download.bytes }];
}

async function importOrder(actor: string, importId: string, client: LexofficeSource, item: Item): Promise<Outcome> {
  const externalId = lexOrderExternalId(item.type, item.id);
  const [known] = await db
    .select({ id: schema.legacyOrderDocuments.id, raw: schema.legacyOrderDocuments.raw })
    .from(schema.legacyOrderDocuments)
    .where(eq(schema.legacyOrderDocuments.externalId, externalId));
  if (known) return (await retryPdf(actor, client, item, known)) ? "pdfNachgeholt" : "known";
  const mapped = mapOrderDocument(item.type, await client.orderDocument(item.type, item.id), item.id);
  if (!mapped) throw new LexofficeError("Belegdatum fehlt oder ist ungültig.");
  const files = await pdfOf(client, item, mapped.number);
  const stored = await withActor(actor, async (tx) => {
    const { contactLexofficeId, ...document } = mapped;
    const [contact] = contactLexofficeId
      ? await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.lexofficeId, contactLexofficeId))
      : [];
    return storeLegacyOrder(tx, { ...document, source: "lexoffice", importId, contactId: contact?.id ?? null }, files);
  });
  // null: ein gleichzeitiger Lauf hat das Dokument schon archiviert
  if (!stored) return "known";
  return stored.files === 0 ? "withoutPdf" : "imported";
}

const day = (value: unknown) => (typeof value === "string" ? (lexDate(value) ?? value) : value);

/**
 * Was das PDF zeigt: Nummer, Datum, Gültigkeit, Titel, Einleitung, Schlusstext, Anschrift, Positionen und Summen. Der Status
 * darf seit der Archivierung weiter sein (etwa von open zu accepted), ebenso Version und Änderungszeit.
 */
function printedContent(document: Record<string, unknown>): Record<string, unknown> {
  // Über JSON wie aus der Datenbank gelesen: ohne undefined
  const d = JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
  const { voucherNumber, title, introduction, remark, address, lineItems, totalPrice } = d;
  return { voucherNumber, voucherDate: day(d.voucherDate), expirationDate: day(d.expirationDate), title, introduction, remark, address, lineItems, totalPrice };
}

/**
 * Gleich in allem, was beide Seiten nennen. Die Sicherung aus der Web-Oberfläche nennt weniger als die Public API (keine
 * Gültigkeit, keine Kennung des Artikels je Position); was einer Seite fehlt, kann sie nicht widerlegen. So gilt ein
 * unverändertes Dokument auch dann als gleich, wenn die Quelle zwischen zwei Läufen wechselt.
 */
function sameWherePresent(a: unknown, b: unknown): boolean {
  if (a === undefined || b === undefined) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => sameWherePresent(value, b[index]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const other = b as Record<string, unknown>;
    return Object.entries(a).every(([key, value]) => sameWherePresent(value, other[key]));
  }
  // Leer und null sind dieselbe fehlende Angabe
  return (a === "" ? null : a) === (b === "" ? null : b);
}

/**
 * Fehlt einem archivierten Dokument das PDF, versucht der nächste Lauf es erneut, wie bei FastBill (#1541). Dokumente mit
 * Datei bleiben unberührt; angehängt wird nur, nie ersetzt. Ein seit der Archivierung geändertes Dokument bekäme ein PDF,
 * das nicht zum Archiv passt.
 */
async function retryPdf(actor: string, client: LexofficeSource, item: Item, known: { id: string; raw: Record<string, unknown> }): Promise<boolean> {
  const [file] = await db
    .select({ id: schema.legacyOrderFiles.id })
    .from(schema.legacyOrderFiles)
    .where(eq(schema.legacyOrderFiles.orderId, known.id))
    .limit(1);
  if (file) return false;
  const files = await pdfOf(client, item, item.number);
  if (files.length === 0) return false;
  if (!sameWherePresent(printedContent(known.raw), printedContent(await client.orderDocument(item.type, item.id))))
    throw new LexofficeError("Seit der Archivierung in Lexware Office geändert. PDF nach Prüfung von Hand nachreichen.");
  return (await withActor(actor, (tx) => attachOrderFiles(tx, known.id, files, "lexoffice"))) > 0;
}
