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

/** Vermerkt am Ende eines Laufs jede XRechnung ohne XML, auch früher übernommene; was schon vermerkt ist, bleibt bei einem Stand */
export async function vermerkeFehlendeXrechnungen(actor: string, importId: string): Promise<void> {
  const v = schema.lexofficeVouchers;
  const rows = await db
    .select({ id: v.id })
    .from(v)
    .where(
      and(
        eq(v.source, "lexoffice"),
        IST_XRECHNUNG,
        sql`not exists (select 1 from lexoffice_voucher_files f where f.voucher_id = ${v.id} and f.role = 'xml')`,
        sql`(select s.state from legacy_file_states s where s.voucher_id = ${v.id} and s.role = 'xml' order by s.created_at desc, s.id desc limit 1)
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

/** Reicht das fehlende XML einer Rechnung nach und schließt damit ihren Dateistand */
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
    const offen = voucher ? ((await offeneDateien(tx)).get(voucher.lexofficeId) ?? []) : [];
    if (!voucher || !offen.some((datei) => datei.role === "xml")) throw new UserError("Zu diesem Beleg fehlt kein XML.");
    // Der jüngste Stand gilt für den ganzen Beleg: Neben einer weiteren offenen Datei stünde er sonst als vollständig da
    if (offen.length > 1) throw new UserError("Zu diesem Beleg fehlt noch eine andere Datei. Hole sie zuerst mit einem neuen Import nach.");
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
