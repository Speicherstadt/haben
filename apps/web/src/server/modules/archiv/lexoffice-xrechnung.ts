import { readEInvoice } from "@haben/dokumente";
import { LexofficeApiError, type LexofficeSource } from "@haben/import";
import { and, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { UserError } from "../../errors.ts";
import { MAX_DOCUMENT_SIZE } from "../../grenzen.ts";
import { loadFile, sniff } from "../../storage.ts";
import { recordFileState } from "./dateistand.ts";
import { attachVoucherFiles } from "./legacy-store.ts";
import { IST_XRECHNUNG, offeneDateien } from "./lexoffice-belege.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

/*
 * XML verschickter XRechnungen aus Lexware Office (#4515). Das PDF dazu ist laut Lexware „solely a preview“ und „not a valid
 * e-invoice“ (developers.lexware.io, Invoices, Download an Invoice File). Die Public API liefert das XML; das Skript für die
 * Web-Oberfläche lädt es nicht, weil die Adresse dafür nicht bekannt ist. Fehlt es, nennt Haben das am Beleg.
 */

/** Das XML einer verschickten Rechnung trägt die Rolle „xml“, das einer empfangenen ist ein Anhang */
const IST_XML = sql`(${schema.lexofficeVoucherFiles.role} = 'xml' or ${schema.lexofficeVoucherFiles.mimeType} like '%xml')`;

/** Empfangene E-Rechnung laut Belegansicht der Web-Oberfläche; das Skript sichert ihr XML nur, wenn Lexware Office es herausgibt */
const EMPFANGENE_E_RECHNUNG = sql<boolean>`(${schema.lexofficeVouchers.raw}#>>'{web,capsa,consideredEInvoice}' = 'true'
  or ${schema.lexofficeVouchers.raw}#>>'{web,details,consideredEInvoice}' = 'true')`;

const xmlVon = (tx: Tx | typeof db, voucherId: string) =>
  tx
    .select({ id: schema.lexofficeVoucherFiles.id })
    .from(schema.lexofficeVoucherFiles)
    .where(and(eq(schema.lexofficeVoucherFiles.voucherId, voucherId), IST_XML))
    .limit(1);

/** Steckt das XML in einer der archivierten Dateien (ZUGFeRD)? */
async function eingebettet(voucherId: string): Promise<boolean> {
  const f = schema.lexofficeVoucherFiles;
  const files = await db.select({ filename: f.filename, mimeType: f.mimeType, sha256: f.sha256 }).from(f).where(eq(f.voucherId, voucherId));
  for (const { sha256, ...file } of files) {
    const bytes = await loadFile(sha256);
    if (await readEInvoice({ ...file, bytes }).catch(() => null)) return true;
  }
  return false;
}

/**
 * Vermerkt am Ende eines Laufs jede E-Rechnung ohne XML, auch früher übernommene. Für den Beleg zählt sein jüngster Stand: Fehlt
 * noch eine andere Datei, bleibt es dabei; ist sie da, vermerkt der nächste Lauf das XML, sonst stünde der Beleg als vollständig da.
 */
export async function vermerkeFehlendeXrechnungen(actor: string, importId: string, progress: LexofficeImportProgress): Promise<void> {
  const v = schema.lexofficeVouchers;
  const rows = await db
    .select({ id: v.id, lexofficeId: v.lexofficeId, number: v.number, xrechnung: IST_XRECHNUNG })
    .from(v)
    .where(
      and(
        eq(v.source, "lexoffice"),
        or(IST_XRECHNUNG, EMPFANGENE_E_RECHNUNG),
        sql`not exists (select 1 from lexoffice_voucher_files f where f.voucher_id = ${v.id} and (f.role = 'xml' or f.mime_type like '%xml'))`,
        sql`coalesce((select s.state from legacy_file_states s where s.voucher_id = ${v.id} order by s.created_at desc, s.id desc limit 1), '')
          not in ('anhang_fehlt', 'abruf_fehlgeschlagen')`,
      ),
    );
  for (const { id, lexofficeId, number, xrechnung } of rows) {
    try {
      if (!xrechnung && (await eingebettet(id))) continue;
    } catch {
      // Ob das XML im PDF steckt, bleibt offen; die übrigen Belege und der Lauf gehen weiter
      progress.failed.push({ lexofficeId, number, message: "Eine archivierte Datei dieses Belegs lässt sich nicht lesen; ob sein XML fehlt, ist ungeprüft." });
      continue;
    }
    const message = xrechnung ? "XRechnung ohne XML übernommen; das PDF ist nur eine Ansicht." : "E-Rechnung ohne XML übernommen.";
    await withActor(actor, async (tx) => {
      // Gesperrt wie beim Nachreichen von Hand: Kam das XML inzwischen, fehlt nichts mehr
      await tx.select({ id: v.id }).from(v).where(eq(v.id, id)).for("update");
      if ((await xmlVon(tx, id)).length > 0) return;
      await recordFileState(tx, id, { state: "anhang_fehlt", role: "xml", sourceFileId: null, message }, { actor, importId });
    });
  }
}

/**
 * Frühere Abrufe haben von empfangenen XRechnungen nur die PDF-Ansicht geholt. Fragt zu jeder dieser PDF-Dateien einmal nach
 * dem XML; die Quelle nennt eins nur, wenn es das Original ist. Kam überall eine Antwort, fragen weitere Läufe nicht mehr.
 */
export async function ladeFruehereXml(actor: string, importId: string, client: LexofficeSource, progress: LexofficeImportProgress, signal: AbortSignal) {
  if (!client.fileXml) return;
  const { lexofficeImports: lauf, lexofficeVouchers: v, lexofficeVoucherFiles: f } = schema;
  const gefragt = and(eq(lauf.status, "fertig"), sql`${lauf.progress}->>'xmlGefragt' = 'true'`);
  if ((await db.select({ id: lauf.id }).from(lauf).where(gefragt).limit(1)).length > 0) return;
  const rows = await db
    .select({ voucherId: v.id, lexofficeId: v.lexofficeId, number: v.number, fileId: f.lexofficeFileId })
    .from(f)
    .innerJoin(v, eq(v.id, f.voucherId))
    .where(
      and(
        eq(v.source, "lexoffice"),
        ne(v.importId, importId),
        eq(f.role, "anhang"),
        eq(f.mimeType, "application/pdf"),
        isNotNull(f.lexofficeFileId),
        sql`coalesce(${v.raw}->>'quelle', '') <> 'lexware-web'`,
        sql`not exists (select 1 from lexoffice_voucher_files x where x.voucher_id = ${v.id} and x.mime_type like '%xml')`,
      ),
    );
  const fehlerVorher = progress.failed.length;
  for (const { voucherId, lexofficeId, number, fileId } of rows) {
    signal.throwIfAborted();
    try {
      const xml = await client.fileXml(fileId!);
      if (!xml) continue;
      const filename = xml.filename ?? `${number || lexofficeId}.xml`;
      await withActor(actor, async (tx) => {
        progress.files += await attachVoucherFiles(tx, voucherId, [
          { role: "anhang", sourceFileId: fileId, filename, mimeType: xml.mimeType, bytes: xml.bytes },
        ]);
        const message = "XML der E-Rechnung bei einem späteren Import nachgeladen.";
        await recordFileState(tx, voucherId, { state: "nachgeladen", role: "anhang", sourceFileId: fileId, message }, { actor, importId });
      });
      progress.nachgeladen = (progress.nachgeladen ?? 0) + 1;
    } catch (error) {
      // Ungültiger Schlüssel und Abbruch (Status 0) gelten für den ganzen Lauf
      if (signal.aborted || (error instanceof LexofficeApiError && [0, 401, 403].includes(error.status))) throw error;
      progress.failed.push({ lexofficeId, number, message: `Ob es zu diesem Beleg ein XML gibt, ließ sich nicht abfragen: ${progressMessage(error)}` });
    }
  }
  progress.xmlGefragt = progress.failed.length === fehlerVorher;
}

/**
 * Reicht das XML einer E-Rechnung nach und schließt damit den Dateistand. Auch ohne Vermerk: Ob die Web-Oberfläche jede XRechnung
 * kennzeichnet, ist nicht belegt.
 */
export async function attachLexofficeXml(actor: string, voucherId: string, upload: { filename: string; bytes: Uint8Array }): Promise<void> {
  if (upload.bytes.byteLength > MAX_DOCUMENT_SIZE || sniff(upload.bytes)?.kind !== "xml") throw new UserError("Wähle das XML der E-Rechnung.");
  const read = await readEInvoice({ ...upload, mimeType: "application/xml" }).catch(() => null);
  if (!read) throw new UserError("Das XML ist keine lesbare E-Rechnung.");
  const v = schema.lexofficeVouchers;
  await withActor(actor, async (tx) => {
    const [voucher] = await tx
      .select({ lexofficeId: v.lexofficeId, number: v.number, ohneBeleg: sql<boolean>`coalesce(${v.raw}->>'ohneBeleg', '') = 'true'` })
      .from(v)
      .where(and(eq(v.id, voucherId), eq(v.source, "lexoffice")))
      .for("update");
    if (!voucher) throw new UserError("Beleg nicht gefunden.");
    if (voucher.ohneBeleg) throw new UserError("Diese Buchung hat in Lexware Office keinen Beleg.");
    if ((await xmlVon(tx, voucherId)).length > 0) throw new UserError("Zu diesem Beleg liegt schon ein XML im Archiv.");
    const offen = (await offeneDateien(tx)).get(voucher.lexofficeId) ?? [];
    // Der jüngste Stand gilt für den ganzen Beleg: Neben einer weiteren offenen Datei stünde er sonst als vollständig da
    if (offen.some((datei) => datei.role !== "xml"))
      throw new UserError("Zu diesem Beleg fehlt noch eine andere Datei. Hole sie zuerst mit einem neuen Import nach.");
    if (read.invoice.number.trim() !== voucher.number.trim())
      throw new UserError(`Das XML gehört zu Rechnung ${read.invoice.number}, nicht zu ${voucher.number}.`);
    await attachVoucherFiles(tx, voucherId, [{ role: "xml", sourceFileId: null, filename: upload.filename, mimeType: "application/xml", bytes: upload.bytes }]);
    await recordFileState(
      tx,
      voucherId,
      { state: "nachgeladen", role: "xml", sourceFileId: null, message: "XML der E-Rechnung von Hand nachgereicht." },
      { actor, importId: null },
    );
  });
}
