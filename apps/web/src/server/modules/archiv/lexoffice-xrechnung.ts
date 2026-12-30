import { readEInvoice } from "@haben/dokumente";
import { and, eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { MAX_DOCUMENT_SIZE } from "../../grenzen.ts";
import { sniff } from "../../storage.ts";
import { recordFileState } from "./dateistand.ts";
import { attachVoucherFiles } from "./legacy-store.ts";
import { IST_XRECHNUNG, offeneDateien } from "./lexoffice-belege.ts";

/*
 * XML verschickter XRechnungen aus Lexware Office (#4515). Das PDF dazu ist laut Lexware „solely a preview“ und „not a valid
 * e-invoice“ (developers.lexware.io, Invoices, Download an Invoice File). Die Public API liefert das XML; das Skript für die
 * Web-Oberfläche lädt es nicht, weil die Adresse dafür nicht bekannt ist. Fehlt es, nennt Haben das am Beleg.
 */

/** Das XML einer verschickten Rechnung trägt die Rolle „xml“, das einer empfangenen ist ein Anhang */
const IST_XML = sql`(${schema.lexofficeVoucherFiles.role} = 'xml' or ${schema.lexofficeVoucherFiles.mimeType} like '%xml')`;

/**
 * Vermerkt am Ende eines Laufs jede XRechnung ohne XML, auch früher übernommene. Für den Beleg zählt sein jüngster Stand: Kam
 * nach dem Vermerk eine andere Datei nach, stünde er sonst als vollständig da; dann vermerkt Haben das XML noch einmal.
 */
export async function vermerkeFehlendeXrechnungen(actor: string, importId: string): Promise<void> {
  const v = schema.lexofficeVouchers;
  const rows = await db
    .select({ id: v.id })
    .from(v)
    .where(
      and(
        eq(v.source, "lexoffice"),
        IST_XRECHNUNG,
        sql`not exists (select 1 from lexoffice_voucher_files f where f.voucher_id = ${v.id} and (f.role = 'xml' or f.mime_type like '%xml'))`,
        sql`(select s.state from legacy_file_states s where s.voucher_id = ${v.id} order by s.created_at desc, s.id desc limit 1)
          is distinct from 'anhang_fehlt'`,
      ),
    );
  if (rows.length === 0) return;
  await withActor(actor, async (tx) => {
    for (const { id } of rows)
      await recordFileState(
        tx,
        id,
        { state: "anhang_fehlt", role: "xml", sourceFileId: null, message: "XRechnung ohne XML übernommen; das PDF ist nur eine Ansicht." },
        { actor, importId },
      );
  });
}

/**
 * Reicht das XML einer E-Rechnung nach und schließt damit den Dateistand. Auch ohne Vermerk: Ob die Web-Oberfläche jede XRechnung
 * kennzeichnet, ist nicht belegt, und frühere Abrufe haben von empfangenen nur die PDF-Ansicht geholt.
 */
export async function attachLexofficeXml(actor: string, voucherId: string, upload: { filename: string; bytes: Uint8Array }): Promise<void> {
  if (upload.bytes.byteLength > MAX_DOCUMENT_SIZE || sniff(upload.bytes)?.kind !== "xml") throw new UserError("Wähle das XML der E-Rechnung.");
  const read = await readEInvoice({ ...upload, mimeType: "application/xml" }).catch(() => null);
  if (!read) throw new UserError("Das XML ist keine lesbare E-Rechnung.");
  const v = schema.lexofficeVouchers;
  await withActor(actor, async (tx) => {
    const [voucher] = await tx
      .select({ lexofficeId: v.lexofficeId, number: v.number })
      .from(v)
      .where(and(eq(v.id, voucherId), eq(v.source, "lexoffice")))
      .for("update");
    if (!voucher) throw new UserError("Beleg nicht gefunden.");
    const [xml] = await tx
      .select({ id: schema.lexofficeVoucherFiles.id })
      .from(schema.lexofficeVoucherFiles)
      .where(and(eq(schema.lexofficeVoucherFiles.voucherId, voucherId), IST_XML))
      .limit(1);
    if (xml) throw new UserError("Zu diesem Beleg liegt schon ein XML im Archiv.");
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
