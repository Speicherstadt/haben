import {
  BuchhaltungsbutlerError,
  DatevParseError,
  previewBuchhaltungsbutlerExport,
  readExportFiles,
  type BuchhaltungsbutlerPreview,
  type BuchhaltungsbutlerVoucher,
  type ExportPart,
} from "@haben/import";
import { eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { isUniqueViolation, UserError } from "../../errors.ts";
import { storeFile } from "../../storage.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { bbAblage, bbOriginaleAblegen } from "./buchhaltungsbutler-ablage.ts";
import { finish, latestImportFor, refreshImportRuns, runningUploadsFor } from "./umzug-lauf.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

const SOURCE = "buchhaltungsbutler" as const;
const running = runningUploadsFor(SOURCE);

export class BuchhaltungsbutlerImportError extends UserError {}

function gelesen<T>(lesen: () => T): T {
  try {
    return lesen();
  } catch (error) {
    if (error instanceof BuchhaltungsbutlerError || error instanceof DatevParseError) throw new BuchhaltungsbutlerImportError(error.message);
    throw error;
  }
}

/** Liest den Export und prüft ihn gegen das Archiv. Er darf hier ohne Belege kommen; ob das reicht, entscheidet, wer importiert */
async function exportPruefen(parts: ExportPart[]) {
  const company = await loadCompany();
  const preview = gelesen(() => previewBuchhaltungsbutlerExport(parts, company.kontenrahmen, { ohneBelege: true }));
  return { preview, ablage: await bbAblage(parts, preview) };
}

export const previewBbExport = async (parts: ExportPart[]) => (await exportPruefen(parts)).preview;

/** Der Buchungsstapel im Export, auch aus einer ZIP */
export const bbStapel = (parts: ExportPart[]): Uint8Array => gelesen(() => readExportFiles(parts, undefined, true)).datev;

export const latestBuchhaltungsbutlerImport = () => latestImportFor("buchhaltungsbutler");

/** `ohneBelege`: Der Stapel darf allein kommen, wenn er danach gebucht wird; sonst fehlte unbemerkt die Belege.zip */
export async function startBuchhaltungsbutlerImport(actor: string, parts: ExportPart[], { ohneBelege = false } = {}) {
  if ((await latestBuchhaltungsbutlerImport())?.status === "laeuft") throw new BuchhaltungsbutlerImportError("Ein BuchhaltungsButler-Import läuft bereits.");
  await refreshImportRuns();
  const { preview, ablage } = await exportPruefen(parts);
  if (preview.ohneBelege && !ohneBelege)
    throw new BuchhaltungsbutlerImportError("Ohne Belege gibt es nichts zu archivieren: ZIP-Datei mit Belegen oder die Belege.zip dazu auswählen.");
  const progress: LexofficeImportProgress = {
    phase: "belege",
    contacts: 0,
    contactsLinked: 0,
    listed: preview.vouchers.length,
    imported: 0,
    skipped: 0,
    files: 0,
    failed: [],
  };
  const [run] = await withActor(actor, (tx) =>
    tx.insert(schema.lexofficeImports).values({ source: SOURCE, progress }).returning({ id: schema.lexofficeImports.id }),
  ).catch((error: unknown) => {
    if (isUniqueViolation(error, "lexoffice_imports_one_running")) throw new BuchhaltungsbutlerImportError("Ein Abruf läuft bereits.");
    throw error;
  });
  const importId = run!.id;
  running.add(importId);
  try {
    progress.datevFileIds = await bbOriginaleAblegen(actor, ablage);
    const linkedContacts = new Set<string>();
    for (const item of preview.vouchers) {
      const imported = await importVoucher(actor, importId, item, linkedContacts);
      if (imported) progress.imported += 1;
      else progress.skipped += 1;
      progress.files += imported ? item.files.length : 0;
      progress.contactsLinked = linkedContacts.size;
      if ((progress.imported + progress.skipped) % 20 === 0) {
        await db.update(schema.lexofficeImports).set({ progress, updatedAt: new Date() }).where(eq(schema.lexofficeImports.id, importId));
      }
    }
    await finish(importId, progress, "fertig", null);
    return { id: importId, ...bbSummary(preview) };
  } catch (error) {
    const message = progressMessage(error);
    await finish(importId, progress, "fehler", message);
    throw error;
  } finally {
    running.delete(importId);
  }
}

export function bbSummary(preview: BuchhaltungsbutlerPreview) {
  return {
    year: preview.year,
    jahre: preview.jahre,
    dateFrom: preview.dateFrom,
    dateTo: preview.dateTo,
    bookings: preview.bookings,
    vouchers: preview.vouchers.length,
    files: preview.files,
    withoutReceipt: preview.withoutReceipt,
    multipleFiles: preview.multipleFiles,
    ohneBelege: preview.ohneBelege,
    warnings: preview.warnings,
  };
}

async function importVoucher(actor: string, importId: string, item: BuchhaltungsbutlerVoucher, linkedContacts: Set<string>): Promise<boolean> {
  return withActor(actor, async (tx) => {
    const [existing] = await tx
      .select({ id: schema.lexofficeVouchers.id })
      .from(schema.lexofficeVouchers)
      .where(eq(schema.lexofficeVouchers.lexofficeId, item.voucher.lexofficeId));
    if (existing) return false;
    const contactId = await findContact(tx, item.voucher.contactName);
    if (contactId) linkedContacts.add(contactId);
    const v = item.voucher;
    const [row] = await tx
      .insert(schema.lexofficeVouchers)
      .values({
        lexofficeId: v.lexofficeId,
        source: SOURCE,
        importId,
        type: v.type,
        direction: v.direction,
        number: v.number,
        date: v.date,
        dueDate: v.dueDate,
        serviceFrom: v.serviceFrom,
        serviceTo: v.serviceTo,
        status: v.status,
        contactId,
        contactName: v.contactName,
        currency: v.currency,
        net: v.net,
        tax: v.tax,
        gross: v.gross,
        taxes: v.taxes,
        categories: v.categories.map((category) => ({ ...category, name: "" })),
        payment: null,
        remark: v.remark,
        raw: item.raw,
      })
      .returning({ id: schema.lexofficeVouchers.id });
    for (const file of item.files) {
      await tx.insert(schema.lexofficeVoucherFiles).values({
        voucherId: row!.id,
        role: file.role,
        lexofficeFileId: null,
        filename: file.filename.slice(0, 200),
        mimeType: file.role === "xml" ? "application/xml" : "application/pdf",
        sha256: await storeFile(file.bytes, tx),
        size: file.bytes.byteLength,
      });
    }
    return true;
  });
}

async function findContact(tx: Tx, name: string): Promise<string | null> {
  if (!name.trim()) return null;
  const matches = await tx
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(sql`lower(btrim(${schema.contacts.name})) = lower(btrim(${name.trim()}))`)
    .limit(2);
  return matches.length === 1 ? matches[0]!.id : null;
}
